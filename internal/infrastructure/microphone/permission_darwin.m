//go:build darwin && cgo

#import <AVFoundation/AVFoundation.h>
#import <Foundation/Foundation.h>
#include "_cgo_export.h"

void stroka_request_microphone(uintptr_t token) {
    @autoreleasepool {
        if (@available(macOS 10.14, *)) {
            // Без пояснения в Info.plist система завершит процесс при запросе.
            NSString *reason = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"];
            if (reason.length == 0) {
                strokaMicrophonePermission(token, -1);
                return;
            }
            [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
                strokaMicrophonePermission(token, granted ? 1 : 0);
            }];
        } else {
            strokaMicrophonePermission(token, 1);
        }
    }
}
