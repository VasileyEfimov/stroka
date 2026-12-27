//go:build desktop && darwin && cgo

#import <Cocoa/Cocoa.h>
#include <string.h>

int copy_file_url(const char *path) {
    __block BOOL ok = NO;
    void (^publish)(void) = ^{
        @autoreleasepool {
            NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
            NSPasteboard *board = [NSPasteboard generalPasteboard];
            [board clearContents];
            ok = [board writeObjects:@[url]];
        }
    };
    if ([NSThread isMainThread]) publish();
    else dispatch_sync(dispatch_get_main_queue(), publish);
    return ok;
}

char *clipboard_file_paths(void) {
    __block char *result = NULL;
    void (^readFiles)(void) = ^{
        @autoreleasepool {
            NSArray *urls = [[NSPasteboard generalPasteboard] readObjectsForClasses:@[[NSURL class]]
                options:@{NSPasteboardURLReadingFileURLsOnlyKey:@YES}];
            NSMutableArray *paths = [NSMutableArray array];
            for (NSURL *url in urls) {
                if (url.isFileURL && url.path) [paths addObject:url.path];
                if (paths.count >= 256) break;
            }
            NSData *data = [NSJSONSerialization dataWithJSONObject:paths options:0 error:nil];
            if (data) result = strndup(data.bytes, data.length);
        }
    };
    if ([NSThread isMainThread]) readFiles();
    else dispatch_sync(dispatch_get_main_queue(), readFiles);
    return result;
}
