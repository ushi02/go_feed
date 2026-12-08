package letter

import (
	"testing"
	"time"
)

func TestLocalDay(t *testing.T) {
	now := time.Date(2026, 12, 8, 23, 30, 0, 0, time.UTC)
	for _, tc := range []struct{ offset, want string }{{"540", "2026-12-09"}, {"-480", "2026-12-08"}, {"", "2026-12-08"}} {
		got, err := localDay(now, tc.offset)
		if err != nil || got != tc.want {
			t.Fatalf("offset %s: %s %v", tc.offset, got, err)
		}
	}
	for _, value := range []string{"NaN", "1500", "-841"} {
		if _, err := localDay(now, value); err == nil {
			t.Fatalf("accepted offset %s", value)
		}
	}
}
