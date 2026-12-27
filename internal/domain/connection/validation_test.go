package connection

import (
	"strings"
	"testing"
)

func TestProfileGuards(t *testing.T) {
	token := Profile{ID: strings.Repeat("a", 32), Name: "test", Engine: K8s, Host: "::1", Port: 443, TLS: true, Password: "local-token"}
	if err := token.Validate(K8s); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Profile){
		func(p *Profile) { p.SavePassword = true },
		func(p *Profile) { p.Host = "server@other" },
		func(p *Profile) { p.Host = "https://host" },
		func(p *Profile) { p.Port = 65536 },
		func(p *Profile) { p.ID = "../other" },
		func(p *Profile) { p.TLS = false },
		func(p *Profile) { p.CA = "-----BEGIN PRIVATE KEY-----\nTQ==\n-----END PRIVATE KEY-----" },
	} {
		p := token
		change(&p)
		if p.Validate(K8s) == nil {
			t.Fatal("приняты небезопасные параметры")
		}
	}
	mongo := Profile{ID: token.ID, Name: "test", Engine: "mongo", Driver: "go", Host: "db", Port: 27017, Database: "test", AuthSource: "admin"}
	if err := mongo.Validate(DB); err != nil || mongo.Portable().AuthSource != "admin" {
		t.Fatal(err)
	}
	mongo.Driver = "unavailable"
	if err := mongo.Validate(DB); err == nil {
		t.Fatal("принят неподдерживаемый драйвер")
	}
}
