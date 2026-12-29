package account

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

// smtpSender delivers sign-in codes by email through an SMTP server (SMTP_HOST,
// SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM). It does not send SMS: phone
// codes wait for a DLT-registered SMS provider (deferred), so the "phone"
// channel is refused.
//
// Port 465 is TLS from the first byte; any other port must offer STARTTLS,
// except on localhost (a relay on the same machine, and the tests).
type smtpSender struct {
	cfg  config.Mail
	from string        // the bare address of cfg.From
	ttl  func() int    // minutes a code works, for the text
	dial time.Duration // connection and conversation timeout
}

func newSMTPSender(cfg config.Mail, ttlMinutes func() int) (*smtpSender, error) {
	addr, err := mail.ParseAddress(cfg.From)
	if err != nil {
		return nil, fmt.Errorf("EMAIL_FROM: %w", err)
	}
	return &smtpSender{cfg: cfg, from: addr.Address, ttl: ttlMinutes, dial: 15 * time.Second}, nil
}

// Supports says which channels this sender can deliver to.
func (s *smtpSender) Supports(channel string) bool { return channel == "email" }

func (s *smtpSender) SendCode(ctx context.Context, channel, target, code string) error {
	if channel != "email" {
		return errNoSender
	}
	deadline := time.Now().Add(s.dial)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	addr := net.JoinHostPort(s.cfg.Host, s.cfg.Port)
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", addr)
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetDeadline(deadline)
	tlsCfg := &tls.Config{ServerName: s.cfg.Host, MinVersion: tls.VersionTLS12}
	secure := false
	if s.cfg.Port == "465" {
		conn = tls.Client(conn, tlsCfg)
		secure = true
	}
	c, err := smtp.NewClient(conn, s.cfg.Host)
	if err != nil {
		return err
	}
	defer c.Close()
	if !secure {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(tlsCfg); err != nil {
				return err
			}
			secure = true
		}
	}
	if !secure && !isLocalhost(s.cfg.Host) {
		return fmt.Errorf("smtp: %s does not offer TLS; a sign-in code is not sent in the clear", s.cfg.Host)
	}
	if s.cfg.User != "" {
		if err := c.Auth(smtp.PlainAuth("", s.cfg.User, s.cfg.Pass, s.cfg.Host)); err != nil {
			return err
		}
	}
	if err := c.Mail(s.from); err != nil {
		return err
	}
	if err := c.Rcpt(target); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(s.message(target, code)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}

// message is the email, in English and Hindi: the language is not known before sign-in.
func (s *smtpSender) message(to, code string) []byte {
	min := s.ttl()
	body := fmt.Sprintf("Your ShyPy code is %s\r\n\r\nIt works for %d minutes. If you did not ask for it, ignore this email.\r\nNever share this code. ShyPy will never ask you for it.\r\n\r\n"+
		"आपका ShyPy कोड %s है\r\n\r\nयह %d मिनट तक चलेगा। अगर आपने यह कोड नहीं माँगा, तो इस ईमेल को अनदेखा करें।\r\nयह कोड किसी को न बताएँ। ShyPy आपसे यह कभी नहीं माँगेगा।\r\n",
		code, min, code, min)
	head := []string{
		"From: " + s.cfg.From,
		"To: " + to,
		"Subject: Your ShyPy code",
		"Date: " + time.Now().UTC().Format(time.RFC1123Z),
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"Content-Transfer-Encoding: 8bit",
		"Auto-Submitted: auto-generated",
	}
	return []byte(strings.Join(head, "\r\n") + "\r\n\r\n" + body)
}

func isLocalhost(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
