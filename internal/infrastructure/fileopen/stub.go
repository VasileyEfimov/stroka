//go:build !windows && (!desktop || !cgo || (!linux && !darwin))

package fileopen

func openAssociated(string) error { return nil }
