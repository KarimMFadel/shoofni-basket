package api

import (
	"net"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
)

const codeWindow = 15 * time.Minute

// addressLimit counts login codes asked for from one address, so one computer
// can't send messages to many phones. It lives in memory: there is one server.
type addressLimit struct {
	mu    sync.Mutex
	most  int
	ends  time.Time
	count map[string]int
}

func (l *addressLimit) allow(address string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if now.After(l.ends) {
		l.ends, l.count = now.Add(codeWindow), map[string]int{}
	}
	l.count[address]++
	return l.count[address] <= l.most
}

// callerAddress is the visitor's address. Behind a proxy it is the last entry of
// X-Forwarded-For, which our proxy wrote; earlier entries may be made up.
func callerAddress(ctx huma.Context, behindProxy bool) string {
	address := ctx.RemoteAddr()
	if host, _, err := net.SplitHostPort(address); err == nil {
		address = host
	}
	if behindProxy {
		list := ""
		ctx.EachHeader(func(name, value string) {
			if strings.EqualFold(name, "X-Forwarded-For") {
				list = value
			}
		})
		if last := strings.TrimSpace(list[strings.LastIndex(list, ",")+1:]); last != "" {
			address = last
		}
	}
	ip, err := netip.ParseAddr(address)
	if err != nil {
		return address
	}
	if ip = ip.Unmap(); ip.Is6() { // one home or phone gets a whole /64
		if p, err := ip.WithZone("").Prefix(64); err == nil {
			return p.String()
		}
	}
	return ip.String()
}
