package letter

import (
	"errors"
	"github.com/gin-gonic/gin"
	"github.com/ushi02/go_feed/backend/internal/httpx"
	"gorm.io/gorm"
	"strconv"
	"time"
)

type Handler struct{ repo *Repo }

func NewHandler(repo *Repo) *Handler { return &Handler{repo} }

// Use the browser's UTC offset, but derive the date from the server clock.
// Clients cannot generate arbitrary historical or future issues.
func localDay(now time.Time, raw string) (string, error) {
	if raw == "" {
		raw = "0"
	}
	offset, err := strconv.Atoi(raw)
	if err != nil || offset < -840 || offset > 840 {
		return "", errors.New("invalid UTC offset")
	}
	return now.UTC().Add(time.Duration(offset) * time.Minute).Format("2006-01-02"), nil
}
func (h *Handler) Today(c *gin.Context) {
	now := time.Now().UTC()
	day, err := localDay(now, c.Query("utc_offset"))
	if err != nil {
		httpx.Fail(c, 400, err.Error())
		return
	}
	result, err := h.repo.Today(c.Request.Context(), httpx.UserID(c), day, now)
	if err != nil {
		httpx.Fail(c, 500, "could not load today's letter")
		return
	}
	c.JSON(200, result)
}
func (h *Handler) Finish(c *gin.Context) {
	day := c.Param("day")
	if _, err := time.Parse("2006-01-02", day); err != nil {
		httpx.Fail(c, 400, "invalid day")
		return
	}
	err := h.repo.Finish(c.Request.Context(), httpx.UserID(c), day, time.Now().UTC())
	if errors.Is(err, gorm.ErrRecordNotFound) {
		httpx.Fail(c, 404, "letter not found")
		return
	}
	if err != nil {
		httpx.Fail(c, 500, "could not finish letter")
		return
	}
	c.Status(204)
}
