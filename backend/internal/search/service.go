package search

import (
	"context"
	"strings"
)

const (
	resultLimit = 30
	maxTerms    = 8
)

type searchRepository interface {
	Search(context.Context, uint64, Criteria) ([]Result, error)
}

type Service struct{ repo searchRepository }

func NewService(repo searchRepository) *Service { return &Service{repo: repo} }

func (s *Service) Search(ctx context.Context, userID uint64, q string) ([]Result, error) {
	terms := searchTerms(q)
	if len(terms) == 0 {
		return nil, ErrEmptyQuery
	}
	return s.repo.Search(ctx, userID, Criteria{Terms: terms, Limit: resultLimit})
}

// searchTerms preserves the input separators and term cap of the search API.
// Punctuation below separates words; it never acts as a search operator.
func searchTerms(q string) []string {
	clean := strings.Map(func(r rune) rune {
		if strings.ContainsRune(`+-<>()~*"@`, r) {
			return ' '
		}
		return r
	}, q)
	var terms []string
	for _, w := range strings.Fields(clean) {
		if len(terms) == maxTerms {
			break
		}
		terms = append(terms, w)
	}
	return terms
}
