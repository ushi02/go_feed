package subscription

import "context"

// Transaction exposes only operations used by subscription mutations. It is
// valid only inside WithinTransaction; returning an error rolls all writes back.
// LockFeed holds the same feed row lock used by the Worker's storage transaction.
// Call it before checking initialization or creating a subscription.
type Transaction interface {
	LockFeed(context.Context, string) (Feed, error)
	IsSubscribed(context.Context, uint64, uint64) (bool, error)
	CountSubscribers(context.Context, uint64) (int64, error)
	CreateSubscription(context.Context, *Subscription) (bool, error)
	ScheduleNow(context.Context, uint64) error
	FindSubscription(context.Context, uint64, uint64) (Subscription, error)
	DeleteSubscription(context.Context, *Subscription) error
	FolderID(context.Context, uint64, string) (uint64, error)
	Backfill(context.Context, uint64, uint64) error
	RemoveFeed(context.Context, uint64, uint64) error
}
