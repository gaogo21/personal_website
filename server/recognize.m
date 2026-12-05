// Reads one image on stdin. Vision runs on this Mac, including when offline.
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
int main(void) {
    @autoreleasepool {
        NSData *data = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
        VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.recognitionLanguages = @[@"zh-Hans", @"en-US"];
        request.usesLanguageCorrection = YES;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithData:data options:@{}];
        if (![handler performRequests:@[request] error:NULL]) return 1;
        NSMutableArray *lines = [NSMutableArray array];
        for (VNRecognizedTextObservation *line in request.results) {
            NSString *text = [[line topCandidates:1] firstObject].string;
            if (text.length) [lines addObject:text];
        }
        NSData *result = [[lines componentsJoinedByString:@"\n"] dataUsingEncoding:NSUTF8StringEncoding];
        [[NSFileHandle fileHandleWithStandardOutput] writeData:result];
    }
    return 0;
}
