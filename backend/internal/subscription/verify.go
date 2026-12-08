package subscription

import (
	"context"
	"net/url"
	"time"

	"github.com/ushi02/go_feed/backend/internal/fetcher"
)

// FeedClient supplies discovery and parsing through the existing protected fetcher.
type FeedClient interface {
	Discover(context.Context, string) ([]fetcher.Candidate, error)
	Fetch(context.Context, string, string, string) (fetcher.Result, error)
}

// subscriptionLookup is the only storage capability feed verification needs.
type subscriptionLookup interface {
	SubscribedToURL(context.Context, uint64, string) (bool, error)
}

// maxVerifyCandidates bounds the fetches one Verify may make.
const maxVerifyCandidates = 3

// verifyFeed finds the feed behind raw (a homepage or a feed URL) and proves it
// exists by fetching and parsing it. Discover alone is not enough: a page can
// advertise a feed link that is broken.
func verifyFeed(ctx context.Context, subscriptions subscriptionLookup, feeds FeedClient, userID uint64, raw string) (Verified, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	candidates, err := feeds.Discover(ctx, raw)
	if err != nil {
		return Verified{}, err
	}
	for i, c := range candidates {
		if i == maxVerifyCandidates {
			break
		}
		res, err := feeds.Fetch(ctx, c.URL, "", "")
		if err != nil || res.Feed == nil {
			continue
		}
		v := Verified{FeedURL: res.FinalURL, Title: res.Feed.Title}
		if v.Title == "" {
			v.Title = c.Title
		}
		// The link comes from the feed's own content; keep it only if it is a plain web address.
		if site, err := fetcher.Canonical(res.Feed.Link); err == nil {
			v.SiteURL = site
		}
		base, _ := url.Parse(res.FinalURL)
		seen := map[string]bool{}
		for _, item := range res.Feed.Items {
			if item == nil || item.Link == "" {
				continue
			}
			link, err := url.Parse(item.Link)
			if err != nil {
				continue
			}
			if base != nil {
				link = base.ResolveReference(link)
			}
			canonical, err := fetcher.Canonical(link.String())
			if err != nil || seen[canonical] {
				continue
			}
			seen[canonical] = true
			summary := item.Description
			if summary == "" {
				summary = item.Content
			}
			v.Articles = append(v.Articles, PreviewArticle{Title: fetcher.PlainText(item.Title, 160), URL: canonical, Summary: fetcher.PlainText(summary, 240)})
			if len(v.Articles) == 5 {
				break
			}
		}
		v.Subscribed, err = subscriptions.SubscribedToURL(ctx, userID, v.FeedURL)
		return v, err
	}
	return Verified{}, ErrNoFeed
}
