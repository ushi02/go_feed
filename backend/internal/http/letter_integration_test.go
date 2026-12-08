package http_test

import (
	"fmt"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/ushi02/go_feed/backend/internal/account"
	"github.com/ushi02/go_feed/backend/internal/entry"
	"github.com/ushi02/go_feed/backend/internal/fetcher"
	"github.com/ushi02/go_feed/backend/internal/letter"
	"github.com/ushi02/go_feed/backend/internal/subscription"
)

func TestDailyLetter(t *testing.T) {
	skipShort(t)
	alice := newClient(t, "letter-alice")
	bob := newClient(t, "letter-bob")
	var a, b account.User
	database.Where("username = ?", "letter-alice").First(&a)
	database.Where("username = ?", "letter-bob").First(&b)
	now := time.Now().UTC().Truncate(time.Microsecond)
	var ownIDs []uint64
	var discoveryID, privateID, disabledID uint64
	for i := 0; i < 6; i++ {
		url := fmt.Sprintf("https://letter-%d.example.test/feed", i)
		f := subscription.Feed{URL: url, URLHash: fetcher.Hash(url), Title: fmt.Sprintf("Author %d", i), InPool: i == 3 || i == 5, LastFetchedAt: &now, NextFetchAt: now.Add(time.Hour)}
		if i == 5 {
			f.DisabledAt = &now
		}
		if err := database.Create(&f).Error; err != nil {
			t.Fatal(err)
		}
		uid := a.ID
		if i == 4 {
			uid = b.ID
		}
		if i < 3 || i == 4 {
			if err := database.Create(&subscription.Subscription{UserID: uid, FeedID: f.ID}).Error; err != nil {
				t.Fatal(err)
			}
		}
		e := entry.Entry{FeedID: f.ID, GUIDHash: fetcher.Hash(url), Title: f.Title, URL: url + "/article", Summary: "A real stored summary", SortAt: now.Add(-time.Hour), PublishedAt: &now}
		if err := database.Create(&e).Error; err != nil {
			t.Fatal(err)
		}
		if i < 3 || i == 4 {
			if err := database.Create(&entry.UserEntry{UserID: uid, EntryID: e.ID}).Error; err != nil {
				t.Fatal(err)
			}
		}
		if i < 3 {
			ownIDs = append(ownIDs, e.ID)
		}
		if i == 3 {
			discoveryID = e.ID
		}
		if i == 4 {
			privateID = e.ID
		}
		if i == 5 {
			disabledID = e.ID
		}
	}
	var issue letter.Letter
	alice.do("GET", "/api/letter?utc_offset=540", nil, 200, &issue)
	if len(issue.Items) != 4 {
		t.Fatalf("want four items, got %+v", issue)
	}
	seen := map[uint64]bool{}
	for _, item := range issue.Items {
		seen[item.ID] = true
		if item.ID == privateID || item.ID == disabledID {
			t.Fatal("letter exposed private or disabled feed")
		}
	}
	for _, id := range append(ownIDs, discoveryID) {
		if !seen[id] {
			t.Fatalf("missing article %d", id)
		}
	}
	alice.do("PATCH", fmt.Sprintf("/api/entries/%d/state", ownIDs[0]), map[string]bool{"read": true, "later": true}, 204, nil)
	var again letter.Letter
	alice.do("GET", "/api/letter?utc_offset=540", nil, 200, &again)
	ids := func(l letter.Letter) []uint64 {
		out := []uint64{}
		for _, i := range l.Items {
			out = append(out, i.ID)
		}
		return out
	}
	if !reflect.DeepEqual(ids(issue), ids(again)) {
		t.Fatal("same-day letter changed after reading")
	}
	for _, i := range again.Items {
		if i.ID == ownIDs[0] && (!i.Read || i.LaterAt == nil) {
			t.Fatal("saved state was not refreshed")
		}
	}
	bob.do("POST", "/api/letter/"+issue.Day+"/finish", nil, 404, nil)
	alice.do("POST", "/api/letter/"+issue.Day+"/finish", nil, 204, nil)
	alice.do("GET", "/api/letter?utc_offset=540", nil, 200, &again)
	if again.FinishedAt == nil {
		t.Fatal("finish did not persist")
	}
	for _, id := range ownIDs[1:] {
		var state entry.UserEntry
		database.Where("user_id=? AND entry_id=?", a.ID, id).First(&state)
		if state.ReadAt != nil {
			t.Fatal("finishing letter marked unread articles read")
		}
	}
	// Simultaneous first opens converge, and tomorrow excludes read articles.
	// Derive tomorrow from the issue's local date, not UTC: after midnight
	// in UTC+9, UTC tomorrow is still the current issue day.
	issueDate, err := time.Parse("2006-01-02", issue.Day)
	if err != nil {
		t.Fatal(err)
	}
	nextDay := issueDate.AddDate(0, 0, 1).Format("2006-01-02")
	repo := letter.NewRepo(database)
	var wg sync.WaitGroup
	results := make(chan letter.Letter, 4)
	errs := make(chan error, 4)
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			l, err := repo.Today(t.Context(), a.ID, nextDay, now.AddDate(0, 0, 1))
			results <- l
			errs <- err
		}()
	}
	wg.Wait()
	close(results)
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var expected []uint64
	for l := range results {
		if expected == nil {
			expected = ids(l)
		} else if !reflect.DeepEqual(expected, ids(l)) {
			t.Fatal("concurrent opens produced different letters")
		}
		for _, item := range l.Items {
			if item.ID == ownIDs[0] {
				t.Fatal("tomorrow included an already read article")
			}
		}
	}
	newClient(t, "letter-empty")
	var empty account.User
	database.Where("username = ?", "letter-empty").First(&empty)
	// A future date beyond the freshness window has no candidates.
	emptyIssue, err := repo.Today(t.Context(), empty.ID, "2027-12-08", now.AddDate(1, 0, 0))
	if err != nil || len(emptyIssue.Items) != 0 {
		t.Fatalf("empty issue: %+v %v", emptyIssue, err)
	}
	alice.do("GET", "/api/letter?utc_offset=9000", nil, 400, nil)
}
