package subscription

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

type addTransaction struct {
	Transaction            // Any unexpected operation fails the test instead of silently succeeding.
	created                bool
	createErr, backfillErr error
	calls                  []string
	feedID, userID         uint64
}

func (tx *addTransaction) CreateSubscription(context.Context, *Subscription) (bool, error) {
	tx.calls = append(tx.calls, "create")
	return tx.created, tx.createErr
}
func (tx *addTransaction) Backfill(_ context.Context, feedID, userID uint64) error {
	tx.calls = append(tx.calls, "backfill")
	tx.feedID, tx.userID = feedID, userID
	return tx.backfillErr
}
func TestAddSubscriptionDeliveryPolicy(t *testing.T) {
	failure := errors.New("storage failure")
	for _, tc := range []struct {
		name                   string
		initialized, created   bool
		createErr, backfillErr error
		wantCalls              []string
		wantErr                error
	}{
		{name: "first fetch delivers later", created: true, wantCalls: []string{"create"}},
		{name: "initialized feed gets backlog", initialized: true, created: true, wantCalls: []string{"create", "backfill"}},
		{name: "existing subscription is not backfilled", initialized: true, wantCalls: []string{"create"}},
		{name: "creation failure stops delivery", initialized: true, createErr: failure, wantCalls: []string{"create"}, wantErr: failure},
		{name: "backfill failure aborts transaction", initialized: true, created: true, backfillErr: failure, wantCalls: []string{"create", "backfill"}, wantErr: failure},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tx := &addTransaction{created: tc.created, createErr: tc.createErr, backfillErr: tc.backfillErr}
			created, err := add(context.Background(), tx, &Subscription{UserID: 42, FeedID: 17}, Feed{ID: 17, Initialized: tc.initialized})
			if created != tc.created || !errors.Is(err, tc.wantErr) || !reflect.DeepEqual(tx.calls, tc.wantCalls) {
				t.Fatalf("created=%v err=%v calls=%v", created, err, tx.calls)
			}
			if len(tx.calls) == 2 && (tx.feedID != 17 || tx.userID != 42) {
				t.Fatalf("backfill feed=%d user=%d", tx.feedID, tx.userID)
			}
		})
	}
}
