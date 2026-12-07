package subscription

import (
	"context"

	"github.com/ushi02/go_feed/backend/internal/entry"
	"gorm.io/gorm"
)

// WithinTransaction binds subscription and delivery writes to one connection
// and transaction, including the feed row lock shared with Worker persistence.
func (r *Repo) WithinTransaction(ctx context.Context, fn func(Transaction) error) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&transactionRepo{Repo: r.WithTx(tx), entries: entry.NewRepo(tx)})
	})
}

type transactionRepo struct {
	*Repo
	entries *entry.Repo
}

func (r *transactionRepo) Backfill(ctx context.Context, feedID, userID uint64) error {
	return r.entries.Backfill(ctx, feedID, &userID)
}

func (r *transactionRepo) RemoveFeed(ctx context.Context, userID, feedID uint64) error {
	return r.entries.RemoveFeed(ctx, userID, feedID)
}

var _ Transaction = (*transactionRepo)(nil)
