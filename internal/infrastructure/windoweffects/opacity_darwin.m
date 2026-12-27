//go:build desktop && darwin && cgo

#import <Cocoa/Cocoa.h>
void stroka_set_opacity(double value) {
 dispatch_async(dispatch_get_main_queue(), ^{
  for (NSWindow *window in NSApp.windows) {
   if ([window.title hasPrefix:@"Stroka"]) { [window setAlphaValue:value]; break; }
  }
 });
}
