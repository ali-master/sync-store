package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/hashicorp/terraform-plugin-sdk/v2/diag"
	"github.com/hashicorp/terraform-plugin-sdk/v2/helper/schema"
	"github.com/hashicorp/terraform-plugin-sdk/v2/helper/validation"
	"github.com/hashicorp/terraform-plugin-sdk/v2/plugin"
)

func main() { plugin.Serve(&plugin.ServeOpts{ProviderFunc: provider}) }

type api struct {
	origin, token string
	http          *http.Client
}
type reply struct {
	Policy  json.RawMessage `json:"policy"`
	Version *int            `json:"version"`
	Digest  string          `json:"digest"`
}

func configure(origin, token string) (*api, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || token == "" {
		return nil, fmt.Errorf("set SYNC_STORE_URL to an HTTPS origin and SYNC_STORE_KEY to an administrator key")
	}
	return &api{origin: "https://" + u.Host, token: token, http: &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

func (a *api) post(ctx context.Context, path string, body any) (reply, error) {
	var envelope struct {
		Payload reply `json:"payload"`
	}
	data, err := json.Marshal(body)
	if err != nil {
		return reply{}, err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", a.origin+"/api/v1/admin/services/default/"+path, bytes.NewReader(data))
	if err != nil {
		return reply{}, err
	}
	req.Header.Set("authorization", "Bearer "+a.token)
	req.Header.Set("x-user-id", "terraform")
	req.Header.Set("x-instance-id", "terraform")
	req.Header.Set("content-type", "application/json")
	res, err := a.http.Do(req)
	if err != nil {
		return reply{}, err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return reply{}, fmt.Errorf("%s returned HTTP %d; recheck credentials and refresh the plan", path, res.StatusCode)
	}
	buf, err := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if err != nil || json.Unmarshal(buf, &envelope) != nil || envelope.Payload.Version == nil {
		return reply{}, fmt.Errorf("invalid response from %s", path)
	}
	return envelope.Payload, nil
}

func policyState(v any) string {
	var data any
	if json.Unmarshal([]byte(v.(string)), &data) != nil {
		return v.(string)
	}
	b, _ := json.Marshal(data)
	return string(b)
}

func provider() *schema.Provider {
	return &schema.Provider{
		ConfigureContextFunc: func(_ context.Context, _ *schema.ResourceData) (any, diag.Diagnostics) {
			a, e := configure(os.Getenv("SYNC_STORE_URL"), os.Getenv("SYNC_STORE_KEY"))
			if e != nil {
				return nil, diag.FromErr(e)
			}
			return a, nil
		},
		ResourcesMap: map[string]*schema.Resource{
			"syncstore_permissions": {
				Description: "One complete project access policy per provider. Destroy detaches state and retains all restrictions.",
				Schema: map[string]*schema.Schema{
					"policy_json": {Type: schema.TypeString, Required: true, Sensitive: true, ValidateFunc: validation.StringIsJSON, StateFunc: policyState},
					"version":     {Type: schema.TypeInt, Computed: true},
					"digest":      {Type: schema.TypeString, Computed: true, Sensitive: true},
				},
				CustomizeDiff: func(ctx context.Context, d *schema.ResourceDiff, meta any) error {
					if !d.HasChange("policy_json") && d.Id() != "" {
						return nil
					}
					if !d.NewValueKnown("policy_json") {
						return fmt.Errorf("supply a policy known at plan time")
					}
					r, err := meta.(*api).post(ctx, "infra/plan", map[string]any{"policy": json.RawMessage(d.Get("policy_json").(string))})
					if err != nil {
						return err
					}
					if len(r.Digest) != 64 {
						return fmt.Errorf("missing plan digest")
					}
					if err = d.SetNewComputed("version"); err != nil {
						return err
					}
					return d.SetNew("digest", r.Digest)
				},
				CreateContext: apply, UpdateContext: apply, ReadContext: read,
				DeleteContext: func(_ context.Context, d *schema.ResourceData, _ any) diag.Diagnostics {
					d.SetId("")
					return nil
				},
			},
		},
	}
}

func apply(ctx context.Context, d *schema.ResourceData, meta any) diag.Diagnostics {
	digest := d.Get("digest").(string)
	if len(digest) != 64 {
		return diag.Errorf("run a fresh plan")
	}
	a := meta.(*api)
	r, e := a.post(ctx, "infra/apply", map[string]any{"policy": json.RawMessage(d.Get("policy_json").(string)), "digest": digest})
	if e != nil {
		return diag.FromErr(e)
	}
	d.SetId(a.origin + "/permissions")
	if e = d.Set("version", *r.Version); e != nil {
		return diag.FromErr(e)
	}
	return nil
}
func read(ctx context.Context, d *schema.ResourceData, meta any) diag.Diagnostics {
	a := meta.(*api)
	if d.Id() != a.origin+"/permissions" {
		return diag.Errorf("provider origin changed")
	}
	r, e := a.post(ctx, "permissions/show", struct{}{})
	if e != nil {
		return diag.FromErr(e)
	}
	if len(r.Policy) == 0 {
		return diag.Errorf("missing policy")
	}
	if e = d.Set("policy_json", policyState(string(r.Policy))); e != nil {
		return diag.FromErr(e)
	}
	if e = d.Set("version", *r.Version); e != nil {
		return diag.FromErr(e)
	}
	return nil
}
