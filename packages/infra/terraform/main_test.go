package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProvider(t *testing.T) {
	if err := provider().InternalValidate(); err != nil {
		t.Fatal(err)
	}
	for _, origin := range []string{"http://example.org", "https://x@y", "https://example.org/path"} {
		if _, err := configure(origin, "secret"); err == nil {
			t.Fatal(origin)
		}
	}
}
func TestGuard(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test" {
			t.Error("wrong credential")
		}
		switch r.URL.Path {
		case "/api/v1/admin/services/default/infra/apply":
			w.WriteHeader(409)
		case "/api/v1/admin/services/default/permissions/show":
			fmt.Fprint(w, `{"payload":{"version":4,"policy":{"roles":[],"bindings":[]}}}`)
		default:
			http.Redirect(w, r, "/api/v1/admin/services/default/permissions/show", 307)
		}
	}))
	defer srv.Close()
	a, err := configure(srv.URL, "test")
	if err != nil {
		t.Fatal(err)
	}
	a.http.Transport = srv.Client().Transport
	ctx := context.Background()
	if r, e := a.post(ctx, "permissions/show", struct{}{}); e != nil || *r.Version != 4 {
		t.Fatal(e)
	}
	for _, path := range []string{"infra/apply", "redirect"} {
		if _, e := a.post(ctx, path, struct{}{}); e == nil {
			t.Fatal(path)
		}
	}
}
