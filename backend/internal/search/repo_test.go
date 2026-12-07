package search

import "testing"

func TestBooleanQuery(t *testing.T) {
	for _, tc := range []struct {
		terms []string
		want  string
	}{
		{[]string{"鲸鱼", "海豚"}, `+"鲸鱼" +"海豚"`},
		{[]string{"golang"}, `+"golang"`},
		{[]string{"山"}, "+山*"},
		{[]string{"a", "b"}, "+a* +b*"},
		{nil, ""},
	} {
		if got := booleanQuery(tc.terms); got != tc.want {
			t.Errorf("booleanQuery(%q) = %q, want %q", tc.terms, got, tc.want)
		}
	}
}
