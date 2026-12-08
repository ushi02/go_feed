package letter

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/ushi02/go_feed/backend/internal/entry"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Selection struct {
	Subscribed []uint64 `json:"subscribed"`
	Discovery  uint64   `json:"discovery"`
}
type row struct {
	UserID     uint64 `gorm:"primaryKey"`
	Day        string `gorm:"primaryKey;type:date"`
	Selection  []byte `gorm:"type:json"`
	CreatedAt  time.Time
	FinishedAt *time.Time
}

func (row) TableName() string { return "daily_letters" }

type Item struct {
	entry.EntryView
	Summary    string `json:"summary"`
	FeedURL    string `json:"feed_url"`
	Kind       string `json:"kind"`
	Subscribed bool   `json:"subscribed"`
}
type Letter struct {
	Day        string     `json:"day"`
	CreatedAt  time.Time  `json:"created_at"`
	FinishedAt *time.Time `json:"finished_at"`
	Items      []Item     `json:"items"`
}
type Repo struct{ db *gorm.DB }

func NewRepo(db *gorm.DB) *Repo { return &Repo{db} }

// Pick one recent unread article per feed first, then fill any remaining slots.
// Public discovery only uses live pool feeds, never another user's private feed.
func (r *Repo) choose(ctx context.Context, uid uint64, day string, now time.Time) (Selection, error) {
	selection := Selection{Subscribed: []uint64{}}
	err := r.db.WithContext(ctx).Raw(`SELECT id FROM (
 SELECT e.id, e.sort_at, ROW_NUMBER() OVER (PARTITION BY e.feed_id ORDER BY e.sort_at DESC, e.id DESC) AS feed_rank
 FROM user_entries ue JOIN entries e ON e.id = ue.entry_id
 JOIN subscriptions s ON s.feed_id = e.feed_id AND s.user_id = ue.user_id
 WHERE ue.user_id = ? AND ue.read_at IS NULL AND TRIM(e.title) <> '' AND e.sort_at >= ? AND e.sort_at <= ?
 ) candidates ORDER BY feed_rank, sort_at DESC, id DESC LIMIT 3`, uid, now.AddDate(0, 0, -30), now).Scan(&selection.Subscribed).Error
	if err != nil {
		return selection, err
	}
	var discovery []uint64
	err = r.db.WithContext(ctx).Raw(`SELECT id FROM (
 SELECT e.id, e.feed_id, ROW_NUMBER() OVER (PARTITION BY e.feed_id ORDER BY e.sort_at DESC, e.id DESC) AS feed_rank
 FROM entries e JOIN feeds f ON f.id = e.feed_id
 WHERE f.in_pool = 1 AND f.disabled_at IS NULL AND f.last_fetched_at IS NOT NULL
 AND e.sort_at >= ? AND e.sort_at <= ? AND e.url <> '' AND TRIM(e.title) <> ''
 AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = ? AND s.feed_id = f.id)
 AND NOT EXISTS (SELECT 1 FROM user_entries ue WHERE ue.user_id = ? AND ue.entry_id = e.id)
 ) candidates WHERE feed_rank = 1 ORDER BY SHA2(CONCAT(?, ':', ?, ':', feed_id), 256), id LIMIT 1`, now.AddDate(0, 0, -30), now, uid, uid, uid, day).Scan(&discovery).Error
	if len(discovery) > 0 {
		selection.Discovery = discovery[0]
	}
	return selection, err
}

// The unique user/day key makes simultaneous first opens converge on one issue.
// Store IDs, then re-check visibility on every read so unsubscribed private data
// or disabled pool feeds cannot leak through a stale snapshot.
func (r *Repo) Today(ctx context.Context, uid uint64, day string, now time.Time) (Letter, error) {
	var saved row
	query := r.db.WithContext(ctx).Where("user_id = ? AND day = ?", uid, day)
	err := query.Take(&saved).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		selection, pickErr := r.choose(ctx, uid, day, now)
		if pickErr != nil {
			return Letter{}, pickErr
		}
		raw, marshalErr := json.Marshal(selection)
		if marshalErr != nil {
			return Letter{}, marshalErr
		}
		saved = row{UserID: uid, Day: day, Selection: raw, CreatedAt: now}
		if err = r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&saved).Error; err != nil {
			return Letter{}, err
		}
		err = r.db.WithContext(ctx).Where("user_id = ? AND day = ?", uid, day).Take(&saved).Error
	}
	if err != nil {
		return Letter{}, err
	}
	var selection Selection
	if err = json.Unmarshal(saved.Selection, &selection); err != nil {
		return Letter{}, err
	}
	result := Letter{Day: day, CreatedAt: saved.CreatedAt, FinishedAt: saved.FinishedAt, Items: []Item{}}
	for _, id := range selection.Subscribed {
		var items []Item
		err = r.db.WithContext(ctx).Raw(`SELECT e.id, e.feed_id, e.title, e.url, e.sort_at, e.published_at,
   f.title AS feed_title, f.url AS feed_url, e.summary, ue.read_at IS NOT NULL AS `+"`read`"+`, ue.starred_at, ue.later_at,
   EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = ue.user_id AND s.feed_id = e.feed_id) AS subscribed
   FROM user_entries ue JOIN entries e ON e.id = ue.entry_id JOIN feeds f ON f.id = e.feed_id
   WHERE ue.user_id = ? AND e.id = ?`, uid, id).Scan(&items).Error
		if err != nil {
			return Letter{}, err
		}
		if len(items) > 0 {
			items[0].Kind = "subscription"
			result.Items = append(result.Items, items[0])
		}
	}
	if selection.Discovery != 0 {
		var items []Item
		err = r.db.WithContext(ctx).Raw(`SELECT e.id, e.feed_id, e.title, e.url, e.sort_at, e.published_at,
   f.title AS feed_title, f.url AS feed_url, e.summary,
   EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = ? AND s.feed_id = e.feed_id) AS subscribed
   FROM entries e JOIN feeds f ON f.id = e.feed_id
   WHERE e.id = ? AND f.in_pool = 1 AND f.disabled_at IS NULL`, uid, selection.Discovery).Scan(&items).Error
		if err != nil {
			return Letter{}, err
		}
		if len(items) > 0 {
			items[0].Kind = "discovery"
			result.Items = append(result.Items, items[0])
		}
	}
	return result, nil
}
func (r *Repo) Finish(ctx context.Context, uid uint64, day string, now time.Time) error {
	res := r.db.WithContext(ctx).Model(&row{}).Where("user_id = ? AND day = ?", uid, day).Update("finished_at", gorm.Expr("COALESCE(finished_at, ?)", now))
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		var n int64
		if err := r.db.WithContext(ctx).Model(&row{}).Where("user_id = ? AND day = ?", uid, day).Count(&n).Error; err != nil {
			return err
		}
		if n == 0 {
			return gorm.ErrRecordNotFound
		}
	}
	return nil
}
