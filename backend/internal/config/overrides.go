package config

import (
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"sort"
	"strings"
)

// Limit overrides. Every number in Limits has a compiled default. A deployment
// can change one without a new build in two ways, applied in this order at
// start-up: the LIMITS_JSON environment variable, then the values an admin
// stored from the console (table config_overrides). The server reads limits
// from a plain struct, so a stored change takes effect at the next restart.

// maxLimit bounds an override so a typing mistake cannot overflow anything.
const maxLimit = 1_000_000_000

// limitFields maps each limit's JSON name to its field index. Fields that are
// not sent to the app (json:"-") are addressed by their Go name, first letter
// lower-cased, so they can still be tuned.
func limitFields() map[string]int {
	t := reflect.TypeOf(Limits{})
	out := make(map[string]int, t.NumField())
	for i := range t.NumField() {
		f := t.Field(i)
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == "" || name == "-" {
			name = strings.ToLower(f.Name[:1]) + f.Name[1:]
		}
		out[name] = i
	}
	return out
}

// LimitKeys lists every limit that can be overridden, sorted.
func LimitKeys() []string {
	fields := limitFields()
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Values returns every limit by key.
func (l Limits) Values() map[string]float64 {
	v := reflect.ValueOf(l)
	out := map[string]float64{}
	for key, i := range limitFields() {
		switch f := v.Field(i); f.Kind() {
		case reflect.Int, reflect.Int64:
			out[key] = float64(f.Int())
		case reflect.Float64:
			out[key] = f.Float()
		}
	}
	return out
}

// CheckLimit says whether key names a limit and value is acceptable for it:
// not negative, not absurdly large, and whole where the limit is a whole number.
func CheckLimit(key string, value float64) error {
	i, ok := limitFields()[key]
	if !ok {
		return fmt.Errorf("unknown limit %q", key)
	}
	if math.IsNaN(value) || value < 0 || value > maxLimit {
		return fmt.Errorf("limit %q must be between 0 and %d", key, maxLimit)
	}
	if reflect.TypeOf(Limits{}).Field(i).Type.Kind() != reflect.Float64 && value != math.Trunc(value) {
		return fmt.Errorf("limit %q must be a whole number", key)
	}
	return nil
}

// Apply sets the given limits. Nothing is changed when any entry is refused.
func (l *Limits) Apply(overrides map[string]float64) error {
	for key, value := range overrides {
		if err := CheckLimit(key, value); err != nil {
			return err
		}
	}
	fields := limitFields()
	v := reflect.ValueOf(l).Elem()
	for key, value := range overrides {
		switch f := v.Field(fields[key]); f.Kind() {
		case reflect.Int, reflect.Int64:
			f.SetInt(int64(value))
		case reflect.Float64:
			f.SetFloat(value)
		}
	}
	return nil
}

// applyLimitsJSON applies LIMITS_JSON, e.g. {"clubMinAccountDays":0}.
func (l *Limits) applyLimitsJSON(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var overrides map[string]float64
	if err := json.Unmarshal([]byte(raw), &overrides); err != nil {
		return fmt.Errorf("LIMITS_JSON is not a JSON object of numbers: %w", err)
	}
	return l.Apply(overrides)
}
