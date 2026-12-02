import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { iosPresentationBootstrapScript } from '../lib/platform/ios-presentation.ts';
const cases = [
 ['iPhone Safari', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15', 'iPhone', 5, true],
 ['iPhone Chrome', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) CriOS/140.0', 'iPhone', 5, true],
 ['iPad mobile', 'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X)', 'iPad', 5, true],
 ['iPad desktop mode', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 'MacIntel', 5, true],
 ['Android Chrome', 'Mozilla/5.0 (Linux; Android 16; Pixel 9)', 'Linux armv8l', 5, false],
 ['macOS Safari', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 'MacIntel', 0, false],
 ['Windows touch PC', 'Mozilla/5.0 (Windows NT 10.0)', 'Win32', 10, false],
];
for(const [name,userAgent,platform,maxTouchPoints,expected] of cases) test(name,()=>{
 const dataset={theme:'olive'};
 runInNewContext(iosPresentationBootstrapScript,{navigator:{userAgent,platform,maxTouchPoints},document:{documentElement:{dataset}}});
 assert.equal(dataset.plaivraPresentation,expected?'ios':undefined);
 assert.equal(dataset.theme,'olive');
});
test('safe if navigator is missing',()=>assert.doesNotThrow(()=>runInNewContext(iosPresentationBootstrapScript,{})));
