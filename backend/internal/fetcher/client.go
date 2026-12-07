package fetcher

import "context"

// Client uses the same bounded, SSRF-protected implementation as Fetch and Discover.
type Client struct{}

func (Client) Discover(ctx context.Context, raw string) ([]Candidate, error) {
	return Discover(ctx, raw)
}

func (Client) Fetch(ctx context.Context, raw, etag, modified string) (Result, error) {
	return Fetch(ctx, raw, etag, modified)
}
