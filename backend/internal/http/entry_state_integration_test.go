package http_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/ushi02/go_feed/backend/internal/account"
	"github.com/ushi02/go_feed/backend/internal/entry"
	"github.com/ushi02/go_feed/backend/internal/fetcher"
	"github.com/ushi02/go_feed/backend/internal/subscription"
)

// Seed deliveries directly: state updates do not need subscription creation,
// a running Worker, or an HTTP feed server.
func TestEntryStateUpdates(t *testing.T) {
	skipShort(t)
	alice := newClient(t, "state-alice")
	newClient(t, "state-bob")
	mallory := newClient(t, "state-mallory")
	userID := func(name string) uint64 {
		t.Helper()
		var user account.User
		if err := database.Where("username = ?", name).First(&user).Error; err != nil {
			t.Fatal(err)
		}
		return user.ID
	}
	aliceID, bobID, malloryID := userID("state-alice"), userID("state-bob"), userID("state-mallory")
	oldRead := time.Date(2020, 1, 2, 3, 4, 5, 123456000, time.UTC)
	oldStar := oldRead.Add(time.Hour)
	url := "https://entry-state.example.test/feed"
	feed := subscription.Feed{URL: url, URLHash: fetcher.Hash(url), NextFetchAt: time.Now().UTC().Add(24 * time.Hour)}
	if err := database.Create(&feed).Error; err != nil {
		t.Fatal(err)
	}
	article := entry.Entry{FeedID: feed.ID, GUIDHash: fetcher.Hash("state-article"), SortAt: oldRead}
	other := entry.Entry{FeedID: feed.ID, GUIDHash: fetcher.Hash("other-article"), SortAt: oldRead}
	for _, e := range []*entry.Entry{&article, &other} {
		if err := database.Create(e).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, state := range []entry.UserEntry{
		{UserID: aliceID, EntryID: article.ID},
		{UserID: bobID, EntryID: article.ID, ReadAt: &oldRead, StarredAt: &oldStar},
		{UserID: aliceID, EntryID: other.ID, ReadAt: &oldRead, StarredAt: &oldStar},
	} {
		if err := database.Create(&state).Error; err != nil {
			t.Fatal(err)
		}
	}
	load := func(t *testing.T, uid, eid uint64) entry.UserEntry {
		t.Helper()
		var state entry.UserEntry
		if err := database.Where("user_id = ? AND entry_id = ?", uid, eid).First(&state).Error; err != nil {
			t.Fatal(err)
		}
		return state
	}
	assertTime := func(t *testing.T, label string, got, want *time.Time, fresh bool, before, after time.Time) {
		t.Helper()
		if fresh {
			if got == nil || got.Before(before) || got.After(after) {
				t.Fatalf("%s = %v, want a timestamp between %v and %v", label, got, before, after)
			}
		} else if (got == nil) != (want == nil) || (got != nil && !got.Equal(*want)) {
			t.Fatalf("%s = %v, want %v", label, got, want)
		}
	}
	path := fmt.Sprintf("/api/entries/%d/state", article.ID)
	for _, tc := range []struct {
		name                 string
		read, star           *time.Time
		body                 map[string]bool
		wantRead, wantStar   *time.Time
		freshRead, freshStar bool
	}{
		{name: "first read preserves star", star: &oldStar, body: map[string]bool{"read": true}, freshRead: true, wantStar: &oldStar},
		{name: "repeated read preserves first time", read: &oldRead, star: &oldStar, body: map[string]bool{"read": true}, wantRead: &oldRead, wantStar: &oldStar},
		{name: "unread preserves star", read: &oldRead, star: &oldStar, body: map[string]bool{"read": false}, wantStar: &oldStar},
		{name: "star preserves read", read: &oldRead, body: map[string]bool{"starred": true}, wantRead: &oldRead, freshStar: true},
		{name: "repeated star refreshes time", read: &oldRead, star: &oldStar, body: map[string]bool{"starred": true}, wantRead: &oldRead, freshStar: true},
		{name: "unstar preserves read", read: &oldRead, star: &oldStar, body: map[string]bool{"starred": false}, wantRead: &oldRead},
		{name: "set both", body: map[string]bool{"read": true, "starred": true}, freshRead: true, freshStar: true},
		{name: "clear both", read: &oldRead, star: &oldStar, body: map[string]bool{"read": false, "starred": false}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := database.Model(&entry.UserEntry{}).Where("user_id = ? AND entry_id = ?", aliceID, article.ID).
				Updates(map[string]any{"read_at": tc.read, "starred_at": tc.star}).Error; err != nil {
				t.Fatal(err)
			}
			c := *alice
			c.t = t
			before := time.Now().UTC().Truncate(time.Microsecond)
			c.do("PATCH", path, tc.body, 204, nil)
			after := time.Now().UTC()
			got := load(t, aliceID, article.ID)
			assertTime(t, "read_at", got.ReadAt, tc.wantRead, tc.freshRead, before, after)
			assertTime(t, "starred_at", got.StarredAt, tc.wantStar, tc.freshStar, before, after)
			for _, untouched := range []entry.UserEntry{load(t, bobID, article.ID), load(t, aliceID, other.ID)} {
				assertTime(t, "untouched read_at", untouched.ReadAt, &oldRead, false, before, after)
				assertTime(t, "untouched starred_at", untouched.StarredAt, &oldStar, false, before, after)
			}
		})
	}

	// Clearing a read and reading again starts a new reading timestamp.
	alice.do("PATCH", path, map[string]bool{"read": true}, 204, nil)
	got := load(t, aliceID, article.ID)
	if got.ReadAt == nil || !got.ReadAt.After(oldRead) {
		t.Fatalf("read after unread = %v, want a new timestamp", got.ReadAt)
	}
	mallory.do("PATCH", path, map[string]bool{"read": true, "starred": true}, 404, nil)
	var count int64
	if err := database.Model(&entry.UserEntry{}).Where("user_id = ? AND entry_id = ?", malloryID, article.ID).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatal("unauthorized update created a delivery")
	}
	// Later is independent of read/star and survives reloads and unsubscribe.
	alice.do("PATCH", path, map[string]bool{"later": true}, 204, nil)
	saved := load(t, aliceID, article.ID)
	if saved.LaterAt == nil {
		t.Fatal("later timestamp was not persisted")
	}
	assertTime(t, "later preserves read", saved.ReadAt, got.ReadAt, false, time.Time{}, time.Time{})
	assertTime(t, "later preserves star", saved.StarredAt, got.StarredAt, false, time.Time{}, time.Time{})
	var listed struct {
		Entries []entry.EntryView `json:"entries"`
	}
	alice.do("GET", "/api/entries?filter=later", nil, 200, &listed)
	if len(listed.Entries) != 1 || listed.Entries[0].ID != article.ID || listed.Entries[0].LaterAt == nil {
		t.Fatalf("later list: %+v", listed)
	}
	mallory.do("PATCH", path, map[string]bool{"later": false}, 404, nil)
	if load(t, bobID, article.ID).LaterAt != nil {
		t.Fatal("later leaked across users")
	}
	alice.do("PATCH", path, map[string]bool{"starred": false}, 204, nil)
	if err := entry.NewRepo(database).RemoveFeed(t.Context(), aliceID, feed.ID); err != nil {
		t.Fatal(err)
	}
	if load(t, aliceID, article.ID).LaterAt == nil {
		t.Fatal("unsubscribe removed saved article")
	}
	alice.do("PATCH", path, map[string]bool{"later": false}, 204, nil)
	alice.do("GET", "/api/entries?filter=later", nil, 200, &listed)
	if len(listed.Entries) != 0 {
		t.Fatal("removed article remains in later list")
	}
	got = load(t, aliceID, article.ID)

	afterDenied := load(t, aliceID, article.ID)
	assertTime(t, "read after denied update", afterDenied.ReadAt, got.ReadAt, false, time.Time{}, time.Time{})
	assertTime(t, "star after denied update", afterDenied.StarredAt, got.StarredAt, false, time.Time{}, time.Time{})
}
