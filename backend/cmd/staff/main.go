// Command staff gives an account a staff role, or takes it away:
//
//	go run ./cmd/staff <user id> <user|moderator|admin>
//
// It connects with DATABASE_URL; without it, to the dev database that
// `go run ./cmd/api` starts. The role takes effect at the person's next sign-in.
package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/db"
)

const devURL = "postgres://shypy:shypy@127.0.0.1:5433/shypy?sslmode=disable"

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "staff:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) != 2 {
		return fmt.Errorf("usage: staff <user id> <user|moderator|admin>")
	}
	id, role := args[0], args[1]
	if !core.IsUUID(id) {
		return fmt.Errorf("%q is not a user id", id)
	}
	if role != "user" && role != "moderator" && role != "admin" {
		return fmt.Errorf("role must be user, moderator or admin")
	}
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		url = devURL
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	pool, err := db.Open(ctx, url)
	if err != nil {
		return err
	}
	defer pool.Close()
	tag, err := pool.Exec(ctx, `update users set role=$2 where id=$1`, id, role)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("no account has the id %s", id)
	}
	fmt.Printf("%s is now %s (from their next sign-in)\n", id, role)
	return nil
}
