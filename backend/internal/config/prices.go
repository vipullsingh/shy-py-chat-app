package config

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
)

// Prices are the price lists of the PRD: what a promotion costs, the Plus
// plans, the coin packs and the monthly spending limits offered on S2. Like
// Limits they have compiled defaults and can be changed by an admin from the
// console without a new build. The rupee amounts are what the app shows until
// the store reports its own price; the store charges what is set there.
type Prices struct {
	Promote     []PromoteOption `json:"promote"`
	Plus        []PlusPlan      `json:"plusPlans"`
	Coins       []CoinPack      `json:"coinPacks"`
	SpendLimits []int           `json:"spendLimits"`
}

type PromoteOption struct {
	Hours int `json:"hours"`
	Coins int `json:"coins"`
}
type PlusPlan struct {
	ProductID string `json:"productId"`
	Months    int    `json:"months"`
	INR       int    `json:"inr"`
}
type CoinPack struct {
	ProductID string `json:"productId"`
	Coins     int    `json:"coins"`
	INR       int    `json:"inr"`
}

func DefaultPrices() Prices {
	return Prices{
		Promote:     []PromoteOption{{1, 50}, {3, 120}, {12, 300}},
		Plus:        []PlusPlan{{"plus_1m", 1, 149}, {"plus_3m", 3, 349}, {"plus_12m", 12, 999}},
		Coins:       []CoinPack{{"coins_100", 100, 89}, {"coins_300", 300, 229}, {"coins_1000", 1000, 649}},
		SpendLimits: []int{100, 300, 500, 1000},
	}
}

// maxPriceRows bounds each list: the screens are built for a handful of options.
const maxPriceRows = 12

var reProductID = regexp.MustCompile(`^[a-z0-9][a-z0-9_.]{0,63}$`)

// PriceKeys lists the price lists that can be overridden, by their JSON name.
func PriceKeys() []string { return []string{"coinPacks", "plusPlans", "promote", "spendLimits"} }

// Get returns one price list by key, or nil for an unknown key.
func (p Prices) Get(key string) any {
	switch key {
	case "promote":
		return p.Promote
	case "plusPlans":
		return p.Plus
	case "coinPacks":
		return p.Coins
	case "spendLimits":
		return p.SpendLimits
	}
	return nil
}

// Set replaces one price list from its JSON. Nothing is changed when the JSON
// is refused: every list needs 1 to 12 rows of whole numbers above zero, and
// product ids (and promotion lengths) must not repeat.
func (p *Prices) Set(key string, raw []byte) error {
	strict := func(into any) error {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		if err := dec.Decode(into); err != nil {
			return fmt.Errorf("%s: %w", key, err)
		}
		return nil
	}
	count := func(n int) error {
		if n < 1 || n > maxPriceRows {
			return fmt.Errorf("%s needs 1 to %d rows", key, maxPriceRows)
		}
		return nil
	}
	amount := func(name string, v int) error {
		if v < 1 || v > maxLimit {
			return fmt.Errorf("%s: %s must be between 1 and %d", key, name, maxLimit)
		}
		return nil
	}
	product := func(seen map[string]bool, id string) error {
		if !reProductID.MatchString(id) {
			return fmt.Errorf("%s: product id %q must be lower-case letters, digits, _ or .", key, id)
		}
		if seen[id] {
			return fmt.Errorf("%s: product id %q is listed twice", key, id)
		}
		seen[id] = true
		return nil
	}
	switch key {
	case "promote":
		var rows []PromoteOption
		if err := strict(&rows); err != nil {
			return err
		}
		if err := count(len(rows)); err != nil {
			return err
		}
		seen := map[int]bool{}
		for _, r := range rows {
			if err := amount("hours", r.Hours); err != nil {
				return err
			}
			if err := amount("coins", r.Coins); err != nil {
				return err
			}
			if seen[r.Hours] {
				return fmt.Errorf("promote: %d hours is listed twice", r.Hours)
			}
			seen[r.Hours] = true
		}
		p.Promote = rows
	case "plusPlans":
		var rows []PlusPlan
		if err := strict(&rows); err != nil {
			return err
		}
		if err := count(len(rows)); err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, r := range rows {
			if err := product(seen, r.ProductID); err != nil {
				return err
			}
			if err := amount("months", r.Months); err != nil {
				return err
			}
			if err := amount("inr", r.INR); err != nil {
				return err
			}
		}
		p.Plus = rows
	case "coinPacks":
		var rows []CoinPack
		if err := strict(&rows); err != nil {
			return err
		}
		if err := count(len(rows)); err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, r := range rows {
			if err := product(seen, r.ProductID); err != nil {
				return err
			}
			if err := amount("coins", r.Coins); err != nil {
				return err
			}
			if err := amount("inr", r.INR); err != nil {
				return err
			}
		}
		p.Coins = rows
	case "spendLimits":
		var rows []int
		if err := strict(&rows); err != nil {
			return err
		}
		if err := count(len(rows)); err != nil {
			return err
		}
		seen := map[int]bool{}
		for _, v := range rows {
			if err := amount("limit", v); err != nil {
				return err
			}
			if seen[v] {
				return fmt.Errorf("spendLimits: %d is listed twice", v)
			}
			seen[v] = true
		}
		p.SpendLimits = rows
	default:
		return fmt.Errorf("unknown price list %q", key)
	}
	return nil
}
