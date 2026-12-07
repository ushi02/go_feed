package search

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

type searchStub struct {
	calls    int
	userID   uint64
	criteria Criteria
	results  []Result
	err      error
}

func (s *searchStub) Search(_ context.Context, userID uint64, criteria Criteria) ([]Result, error) {
	s.calls++
	s.userID, s.criteria = userID, criteria
	return s.results, s.err
}

func TestSearchCriteria(t *testing.T) {
	for _, tc := range []struct {
		input string
		terms []string
	}{
		{"鲸鱼 海豚", []string{"鲸鱼", "海豚"}},
		{"  golang  ", []string{"golang"}},
		{"山", []string{"山"}},
		{`鲸鱼 -"(*`, []string{"鲸鱼"}},
		{`a+b`, []string{"a", "b"}},
		{"1 2 3 4 5 6 7 8 9 10", []string{"1", "2", "3", "4", "5", "6", "7", "8"}},
		{"鲸鱼\t海豚\n山", []string{"鲸鱼", "海豚", "山"}},
	} {
		t.Run(tc.input, func(t *testing.T) {
			repo := &searchStub{results: []Result{{EntryID: 42}}}
			got, err := NewService(repo).Search(context.Background(), 17, tc.input)
			if err != nil || !reflect.DeepEqual(got, repo.results) {
				t.Fatalf("results = %v, %v", got, err)
			}
			if repo.calls != 1 || repo.userID != 17 || repo.criteria.Limit != 30 || !reflect.DeepEqual(repo.criteria.Terms, tc.terms) {
				t.Fatalf("calls=%d user=%d criteria=%+v, want terms=%v", repo.calls, repo.userID, repo.criteria, tc.terms)
			}
		})
	}
}

func TestEmptySearchDoesNotQueryRepository(t *testing.T) {
	for _, input := range []string{"", " \t\n", `+-<>()~*"@`} {
		repo := &searchStub{}
		_, err := NewService(repo).Search(context.Background(), 17, input)
		if !errors.Is(err, ErrEmptyQuery) || repo.calls != 0 {
			t.Fatalf("input=%q err=%v calls=%d", input, err, repo.calls)
		}
	}
}

func TestSearchRepositoryError(t *testing.T) {
	want := errors.New("query failed")
	_, err := NewService(&searchStub{err: want}).Search(context.Background(), 17, "鲸鱼")
	if !errors.Is(err, want) {
		t.Fatalf("error = %v, want %v", err, want)
	}
}
