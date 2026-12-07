package subscription

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/mmcdole/gofeed"
	"github.com/ushi02/go_feed/backend/internal/fetcher"
)

type feedStub struct {
	candidates  []fetcher.Candidate
	discoverErr error
	results     map[string]fetcher.Result
	calls       []string
}

func (f *feedStub) Discover(context.Context, string) ([]fetcher.Candidate, error) {
	return f.candidates, f.discoverErr
}
func (f *feedStub) Fetch(_ context.Context, url, etag, modified string) (fetcher.Result, error) {
	f.calls = append(f.calls, url)
	if etag != "" || modified != "" {
		return fetcher.Result{}, errors.New("verification must request a full feed")
	}
	if result, ok := f.results[url]; ok {
		return result, nil
	}
	return fetcher.Result{}, errors.New("fetch failed")
}

type lookupStub struct {
	calls      int
	userID     uint64
	url        string
	subscribed bool
	err        error
}

func (s *lookupStub) SubscribedToURL(_ context.Context, userID uint64, url string) (bool, error) {
	s.calls++
	s.userID, s.url = userID, url
	return s.subscribed, s.err
}

func TestVerifyFeedCandidates(t *testing.T) {
	good := fetcher.Result{FinalURL: "https://example.test/final.xml", Feed: &gofeed.Feed{Title: "Parsed title", Link: "https://example.test/"}}
	for _, tc := range []struct {
		name       string
		candidates []fetcher.Candidate
		results    map[string]fetcher.Result
		calls      []string
		wantErr    error
	}{
		{"first fails second succeeds", []fetcher.Candidate{{URL: "one"}, {URL: "two"}, {URL: "three"}}, map[string]fetcher.Result{"two": good}, []string{"one", "two"}, nil},
		{"at most three candidates", []fetcher.Candidate{{URL: "one"}, {URL: "two"}, {URL: "three"}, {URL: "four"}}, map[string]fetcher.Result{"four": good}, []string{"one", "two", "three"}, ErrNoFeed},
		{"third candidate can succeed", []fetcher.Candidate{{URL: "one"}, {URL: "two"}, {URL: "three"}}, map[string]fetcher.Result{"three": good}, []string{"one", "two", "three"}, nil},
		{"all fail", []fetcher.Candidate{{URL: "one"}, {URL: "two"}}, nil, []string{"one", "two"}, ErrNoFeed},
		{"nil parsed feed is rejected", []fetcher.Candidate{{URL: "one"}}, map[string]fetcher.Result{"one": {}}, []string{"one"}, ErrNoFeed},
		{"no candidates", nil, nil, nil, ErrNoFeed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			feeds := &feedStub{candidates: tc.candidates, results: tc.results}
			lookup := &lookupStub{subscribed: true}
			got, err := verifyFeed(context.Background(), lookup, feeds, 42, "https://example.test/")
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("err=%v, want %v", err, tc.wantErr)
			}
			if !reflect.DeepEqual(feeds.calls, tc.calls) {
				t.Fatalf("fetches=%v, want %v", feeds.calls, tc.calls)
			}
			if tc.wantErr != nil {
				if lookup.calls != 0 {
					t.Fatal("subscription queried before successful verification")
				}
			} else {
				if lookup.calls != 1 || lookup.userID != 42 || lookup.url != good.FinalURL {
					t.Fatalf("lookup=%+v", lookup)
				}
				if got.FeedURL != good.FinalURL || got.Title != "Parsed title" || got.SiteURL != "https://example.test/" || !got.Subscribed {
					t.Fatalf("verified=%+v", got)
				}
			}
		})
	}
}

func TestVerifyFeedErrorsAndMetadata(t *testing.T) {
	failure := errors.New("dependency failed")
	t.Run("discovery error", func(t *testing.T) {
		feeds := &feedStub{discoverErr: failure}
		lookup := &lookupStub{}
		_, err := verifyFeed(context.Background(), lookup, feeds, 42, "input")
		if !errors.Is(err, failure) || len(feeds.calls) != 0 || lookup.calls != 0 {
			t.Fatalf("err=%v fetches=%v lookup=%+v", err, feeds.calls, lookup)
		}
	})
	for _, subscribed := range []bool{false, true} {
		feeds := &feedStub{candidates: []fetcher.Candidate{{URL: "feed", Title: "Candidate title"}}, results: map[string]fetcher.Result{"feed": {FinalURL: "https://example.test/feed", Feed: &gofeed.Feed{Link: "javascript:alert(1)"}}}}
		lookup := &lookupStub{subscribed: subscribed}
		got, err := verifyFeed(context.Background(), lookup, feeds, 42, "input")
		if err != nil || got.Title != "Candidate title" || got.SiteURL != "" || got.Subscribed != subscribed {
			t.Fatalf("got=%+v err=%v", got, err)
		}
		lookup.err = failure
		_, err = verifyFeed(context.Background(), lookup, feeds, 42, "input")
		if !errors.Is(err, failure) {
			t.Fatalf("lookup error=%v", err)
		}
	}
}
