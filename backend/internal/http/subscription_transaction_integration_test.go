package http_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ushi02/go_feed/backend/internal/account"
	"github.com/ushi02/go_feed/backend/internal/fetcher"
	"github.com/ushi02/go_feed/backend/internal/subscription"
	"github.com/ushi02/go_feed/backend/internal/worker"
	"gorm.io/gorm"
)

func subscriptionUserID(t *testing.T, name string) uint64 {
	t.Helper()
	var user account.User
	if err := database.Where("username = ?", name).First(&user).Error; err != nil {
		t.Fatal(err)
	}
	return user.ID
}

func TestSubscriptionBackfillFailureRollsBack(t *testing.T) {
	skipShort(t)
	newClient(t, "tx-backfill")
	uid := subscriptionUserID(t, "tx-backfill")
	feed := insertFeed(t, "https://tx-backfill.example/feed", false, time.Now().Add(24*time.Hour))
	addEntries(t, feed, 2)
	if err := database.Model(&feed).Update("initialized", true).Error; err != nil {
		t.Fatal(err)
	}
	// A real MySQL error in the delivery statement must roll back the preceding
	// subscription insert, not just the deliveries themselves.
	// Test-local constraint produces an actual SQL error without requiring
	// trigger administration privileges. No deliveries exist for this user yet.
	constraint := fmt.Sprintf("ALTER TABLE user_entries ADD CONSTRAINT fail_backfill CHECK (user_id <> %d)", uid)
	if err := database.Exec(constraint).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := database.Exec("ALTER TABLE user_entries DROP CHECK fail_backfill").Error; err != nil {
			t.Error(err)
		}
	})
	svc := subscription.NewService(subscription.NewRepo(database), fetcher.Client{})
	_, err := svc.Subscribe(context.Background(), uid, feed.URL, nil)
	if err == nil || !strings.Contains(err.Error(), "fail_backfill") {
		t.Fatalf("Subscribe error=%v", err)
	}
	for _, table := range []string{"subscriptions", "user_entries"} {
		var n int64
		if err := database.Table(table).Where("user_id = ?", uid).Count(&n).Error; err != nil {
			t.Fatal(err)
		}
		if n != 0 {
			t.Fatalf("%s retained %d rows after failed backfill", table, n)
		}
	}
	// OPML also creates folders inside the transaction; these must roll back too.
	_, _, err = svc.Import(context.Background(), uid, []subscription.ImportItem{{URL: feed.URL, Folder: "Rollback folder"}})
	if err == nil || !strings.Contains(err.Error(), "fail_backfill") {
		t.Fatalf("Import error=%v", err)
	}
	for _, table := range []string{"folders", "subscriptions", "user_entries"} {
		var n int64
		if err := database.Table(table).Where("user_id = ?", uid).Count(&n).Error; err != nil {
			t.Fatal(err)
		}
		if n != 0 {
			t.Fatalf("%s retained %d rows after failed import", table, n)
		}
	}
}

func TestUnsubscribeFailureRollsBack(t *testing.T) {
	skipShort(t)
	alice := newClient(t, "tx-unsubscribe")
	uid := subscriptionUserID(t, "tx-unsubscribe")
	feed := insertFeed(t, "https://tx-unsubscribe.example/feed", false, time.Now().Add(24*time.Hour))
	entries := addEntries(t, feed, 2)
	if err := database.Model(&feed).Update("initialized", true).Error; err != nil {
		t.Fatal(err)
	}
	svc := subscription.NewService(subscription.NewRepo(database), fetcher.Client{})
	sub, err := svc.Subscribe(context.Background(), uid, feed.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	alice.do("PATCH", fmt.Sprintf("/api/entries/%d/state", entries[0].ID), map[string]bool{"starred": true}, 204, nil)
	failure := errors.New("injected failure after subscription deletion")
	hook := "test:unsubscribe-rollback"
	if err := database.Callback().Delete().After("gorm:delete").Register(hook, func(tx *gorm.DB) {
		if tx.Statement.Table == "subscriptions" && tx.RowsAffected == 1 && tx.Error == nil {
			tx.AddError(failure)
		}
	}); err != nil {
		t.Fatal(err)
	}
	defer database.Callback().Delete().Remove(hook)
	if err := svc.Unsubscribe(context.Background(), uid, sub.ID); !errors.Is(err, failure) {
		t.Fatalf("Unsubscribe error=%v", err)
	}
	var count int64
	if err := database.Table("subscriptions").Where("id = ?", sub.ID).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatal("subscription deletion did not roll back")
	}
	var deliveries, starred int64
	if err := database.Table("user_entries").Where("user_id = ?", uid).Count(&deliveries).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.Table("user_entries").Where("user_id = ? AND starred_at IS NOT NULL", uid).Count(&starred).Error; err != nil {
		t.Fatal(err)
	}
	if deliveries != 2 || starred != 1 {
		t.Fatalf("after rollback: deliveries=%d starred=%d", deliveries, starred)
	}
}

// Force both lock orderings using the real Worker. Test-only GORM callbacks
// pause the winner after SELECT FOR UPDATE; the loser must wait for its commit.
func TestSubscribeDuringFirstFetch(t *testing.T) {
	skipShort(t)
	for _, subscriptionFirst := range []bool{false, true} {
		name := "worker-first"
		if subscriptionFirst {
			name = "subscription-first"
		}
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			fetching, allowFetch := make(chan struct{}), make(chan struct{})
			var fetchOnce, releaseFetch sync.Once
			releaseHTTP := func() { releaseFetch.Do(func() { close(allowFetch) }) }
			defer releaseHTTP()
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				fetchOnce.Do(func() { close(fetching) })
				select {
				case <-allowFetch:
				case <-r.Context().Done():
					return
				}
				fmt.Fprint(w, `<rss version="2.0"><channel><title>Transaction feed</title><link>https://example.test/</link>`)
				for i := 1; i <= 25; i++ {
					fmt.Fprint(w, item(i))
				}
				fmt.Fprint(w, "</channel></rss>")
			}))
			defer server.Close()
			feed := insertFeed(t, server.URL+"/feed.xml", true, time.Now().Add(-time.Hour))
			username := "tx-" + name
			newClient(t, username)
			uid := subscriptionUserID(t, username)
			locked, releaseLock, contending, acquired := make(chan struct{}), make(chan struct{}), make(chan struct{}), make(chan struct{})
			var lockOnce, releaseOnce, contendOnce, acquiredOnce sync.Once
			unlock := func() { releaseOnce.Do(func() { close(releaseLock) }) }
			defer unlock()
			// Identify only the two locking queries for this feed; ordinary reads and
			// Worker's SKIP LOCKED claim must keep running.
			lockKind := func(tx *gorm.DB) (bool, bool) {
				sql := tx.Statement.SQL.String()
				if tx.Statement.Table != "feeds" || !strings.Contains(sql, "FOR UPDATE") || strings.Contains(sql, "SKIP LOCKED") {
					return false, false
				}
				if strings.Contains(sql, "lease_token =") {
					return true, false
				}
				if strings.Contains(sql, "url_hash =") {
					return true, true
				}
				return false, false
			}
			hook := "test:first-fetch-lock"
			if err := database.Callback().Query().After("gorm:query").Register(hook, func(tx *gorm.DB) {
				relevant, isSubscription := lockKind(tx)
				if !relevant || tx.Error != nil {
					return
				}
				current, ok := tx.Statement.Dest.(*subscription.Feed)
				if !ok || current.ID != feed.ID {
					return
				}
				if isSubscription == subscriptionFirst {
					lockOnce.Do(func() {
						close(locked)
						select {
						case <-releaseLock:
						case <-ctx.Done():
						}
					})
				} else {
					acquiredOnce.Do(func() { close(acquired) })
				}
			}); err != nil {
				t.Fatal(err)
			}
			defer database.Callback().Query().Remove(hook)
			// Worker starts its lock query after HTTP is released; subscribing first
			// attempts the feed upsert, which also waits on the same row lock.
			beforeHook := "test:first-fetch-contender"
			if err := database.Callback().Query().Before("gorm:query").Register(beforeHook, func(tx *gorm.DB) {
				if subscriptionFirst && tx.Statement.Table == "feeds" {
					if _, ok := tx.Statement.Clauses["FOR"]; ok {
						where := fmt.Sprint(tx.Statement.Clauses["WHERE"])
						if strings.Contains(where, "lease_token") {
							contendOnce.Do(func() { close(contending) })
						}
					}
				}
			}); err != nil {
				t.Fatal(err)
			}
			defer database.Callback().Query().Remove(beforeHook)
			if err := database.Callback().Create().Before("gorm:create").Register(beforeHook, func(tx *gorm.DB) {
				if !subscriptionFirst {
					if f, ok := tx.Statement.Dest.(*subscription.Feed); ok && f.URL == feed.URL {
						contendOnce.Do(func() { close(contending) })
					}
				}
			}); err != nil {
				t.Fatal(err)
			}
			defer database.Callback().Create().Remove(beforeHook)
			wait := func(ch <-chan struct{}, what string) {
				t.Helper()
				select {
				case <-ch:
				case <-ctx.Done():
					t.Fatalf("timed out waiting for %s", what)
				}
			}
			workerDone := make(chan struct{})
			go func() { worker.NewWorker(database).Run(ctx); close(workerDone) }()
			defer func() { cancel(); unlock(); releaseHTTP(); <-workerDone }()
			wait(fetching, "HTTP fetch")
			done := make(chan error, 1)
			subscribe := func() {
				go func() {
					_, err := subscription.NewService(subscription.NewRepo(database), fetcher.Client{}).Subscribe(ctx, uid, feed.URL, nil)
					done <- err
				}()
			}
			if subscriptionFirst {
				subscribe()
				wait(locked, "subscription lock")
				releaseHTTP()
			} else {
				releaseHTTP()
				wait(locked, "worker lock")
				subscribe()
			}
			wait(contending, "competing transaction")
			select {
			case <-acquired:
				t.Fatal("competing transaction bypassed the feed lock")
			case <-time.After(100 * time.Millisecond):
			}
			unlock()
			select {
			case err := <-done:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			wait(acquired, "competing transaction lock")
			waitFetched(t, feed.URL)
			var titles []string
			if err := database.Table("user_entries ue").Joins("JOIN entries e ON e.id = ue.entry_id").Where("ue.user_id = ? AND e.feed_id = ?", uid, feed.ID).Order("e.sort_at DESC, e.id DESC").Pluck("e.title", &titles).Error; err != nil {
				t.Fatal(err)
			}
			var want []string
			for i := 25; i >= 6; i-- {
				want = append(want, fmt.Sprintf("Post %02d", i))
			}
			if !equal(titles, want) {
				t.Fatalf("deliveries=%v, want %v", titles, want)
			}
			var rows int64
			if err := database.Table("entries").Where("feed_id = ?", feed.ID).Count(&rows).Error; err != nil {
				t.Fatal(err)
			}
			if rows != 25 {
				t.Fatalf("stored %d entries, want 25", rows)
			}
		})
	}
}
