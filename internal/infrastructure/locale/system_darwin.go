//go:build cgo

package locale

/*
#cgo LDFLAGS: -framework CoreFoundation
#include <CoreFoundation/CoreFoundation.h>

static void stroka_language(char *code, int size) {
    CFArrayRef languages = CFLocaleCopyPreferredLanguages();
    if (!languages) return;
    if (CFArrayGetCount(languages) > 0) {
        CFStringRef first = (CFStringRef)CFArrayGetValueAtIndex(languages, 0);
        if (!CFStringGetCString(first, code, size, kCFStringEncodingUTF8)) code[0] = 0;
    }
    CFRelease(languages);
}
*/
import "C"

func System() string {
	// У приложений, запущенных из Finder, LANG может отсутствовать.
	var code [128]C.char
	C.stroka_language(&code[0], C.int(len(code)))
	return C.GoString(&code[0])
}
