package account

import (
	"html/template"
	"net/http"
	"strings"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Shared links (H1, H4, P1, P2). The app shares https://<share host>/t/<topic id>
// and /u/<user id>. The share host must send these paths, and /.well-known/,
// to this server. On a phone with ShyPy installed the system opens the app
// (universal links on iOS, app links on Android), because the two well-known
// files below name the app. Everywhere else the link shows a small page that
// offers the app.
//
// The page never shows the topic or the profile: what a person posted is for
// signed-in adults, not for whoever holds a link.

// appleAppSiteAssociation is /.well-known/apple-app-site-association.
func (s *svc) appleAppSiteAssociation(w http.ResponseWriter, _ *http.Request) error {
	details := []any{}
	if id := s.app.Cfg.Links.AppleAppID; id != "" {
		details = append(details, map[string]any{
			"appIDs":     []string{id},
			"components": []map[string]string{{"/": "/t/*"}, {"/": "/u/*"}},
		})
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	return httpx.OK(w, map[string]any{"applinks": map[string]any{"details": details}})
}

// assetLinks is /.well-known/assetlinks.json.
func (s *svc) assetLinks(w http.ResponseWriter, _ *http.Request) error {
	out := []any{}
	if l := s.app.Cfg.Links; l.AndroidPackage != "" && len(l.AndroidCertSHA256) > 0 {
		out = append(out, map[string]any{
			"relation": []string{"delegate_permission/common.handle_all_urls"},
			"target": map[string]any{
				"namespace": "android_app", "package_name": l.AndroidPackage, "sha256_cert_fingerprints": l.AndroidCertSHA256,
			},
		})
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	return httpx.OK(w, out)
}

// Colours are the dark theme of design/tokens.json: bg, surface, ink, ink2, line, primary, primaryInk.
var sharePage = template.Must(template.New("share").Parse(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>ShyPy</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #140A12; color: #FFF3EE;
         font-family: Inter, 'Segoe UI', Roboto, 'Noto Sans', 'Nirmala UI', sans-serif; }
  main { max-width: 22rem; margin: 1.25rem; padding: 1.5rem; background: #21121D; border: 1px solid #40283A; border-radius: 22px; }
  h1 { margin: 0 0 .5rem; font-size: 1.375rem; }
  p { margin: 0 0 1rem; color: #CBB4C0; line-height: 1.5; }
  a.open { display: block; min-height: 44px; line-height: 44px; text-align: center; border-radius: 28px; background: #DD0F66; color: #FFFFFF;
           font-weight: 600; text-decoration: none; }
  a.get { display: block; margin-top: 1rem; text-align: center; color: #FFF3EE; }
  small { display: block; margin-top: 1.25rem; color: #CBB4C0; }
</style>
</head>
<body>
<main>
  <h1>{{.Title}}</h1>
  <p>{{.Body}}</p>
  <p lang="hi">{{.BodyHI}}</p>
  <a class="open" href="{{.AppURL}}">Open in ShyPy · ShyPy में खोलें</a>
  <a class="get" href="{{.StoreURL}}">Get the app · ऐप पाएँ</a>
  <small>ShyPy is for adults (18+). · ShyPy केवल वयस्कों (18+) के लिए है।</small>
</main>
</body>
</html>
`))

// shareLanding answers /t/{id} and /u/{id} in a browser.
func (s *svc) shareLanding(kind string) httpx.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		id := r.PathValue("id")
		if !core.IsUUID(id) {
			return httpx.ErrNotFound
		}
		data := struct {
			Title, Body, BodyHI, StoreURL string
			AppURL                        template.URL
		}{
			Title:    "Someone shared a topic with you",
			Body:     "Open it in ShyPy to read it and ask to talk. A call starts only when you both agree.",
			BodyHI:   "इसे पढ़ने और बात करने का अनुरोध भेजने के लिए ShyPy में खोलें। कॉल तभी शुरू होती है जब दोनों राज़ी हों।",
			AppURL:   template.URL("shypy://topic/" + id), // id is a checked UUID
			StoreURL: s.app.Cfg.Links.AndroidStoreURL,
		}
		if kind == "user" {
			data.Title = "Someone shared a profile with you"
			data.Body = "Open it in ShyPy to see the profile. A call starts only when you both agree."
			data.BodyHI = "प्रोफ़ाइल देखने के लिए इसे ShyPy में खोलें। कॉल तभी शुरू होती है जब दोनों राज़ी हों।"
			data.AppURL = template.URL("shypy://user/" + id)
		}
		if ua := r.UserAgent(); strings.Contains(ua, "iPhone") || strings.Contains(ua, "iPad") {
			data.StoreURL = s.app.Cfg.Links.IOSStoreURL
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		return sharePage.Execute(w, data)
	}
}
