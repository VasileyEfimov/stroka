//go:build desktop && darwin && cgo

#import <Cocoa/Cocoa.h>

void open_document(const char *path) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
        dispatch_async(dispatch_get_main_queue(), ^{
            NSWorkspace *workspace = [NSWorkspace sharedWorkspace];
            NSURL *app = [workspace URLForApplicationToOpenURL:url];
            if (!app || [app isEqual:url]) return;
            if (@available(macOS 10.15, *)) {
                [workspace openURLs:@[url] withApplicationAtURL:app
                      configuration:[NSWorkspaceOpenConfiguration configuration]
                  completionHandler:nil];
            } else {
                [workspace openFile:url.path withApplication:app.path];
            }
        });
    }
}
