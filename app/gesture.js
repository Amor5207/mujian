import { FilesetResolver, HandLandmarker } from '../vendor/vision_bundle.js';

export async function createHandGesture(video, onGesture) {
  var base = new URL('../vendor/', import.meta.url).href;      /* works from any mount path */
  var fileset = await FilesetResolver.forVisionTasks(base.replace(/\/$/, ''));
  var opts = {
    baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate: 'GPU' },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
  };
  var hand;
  try { hand = await HandLandmarker.createFromOptions(fileset, opts); }
  catch (e) { opts.baseOptions.delegate = 'CPU'; hand = await HandLandmarker.createFromOptions(fileset, opts); }
  var running = true, prevX = null, prevT = 0, lastFire = 0;
  function classify(lm) {
    var ext = [8, 12, 16, 20].map(function (tip) { return lm[tip].y < lm[tip - 2].y; });
    var n = ext.filter(Boolean).length;
    var thumbUp = lm[4].y < lm[3].y - 0.015;
    if (n >= 4) return 'palm';
    if (n <= 1) return thumbUp ? 'thumb' : 'fist';
    return '';
  }
  function loop() {
    if (!running) return;
    if (video && video.readyState >= 2) {
      var now = performance.now();
      var res = null;
      try { res = hand.detectForVideo(video, now); } catch (e) {}
      var lm = res && res.landmarks && res.landmarks[0];
      if (lm) {
        var x = lm[9].x;
        if (prevX != null && now - lastFire > 650) {
          var dx = x - prevX, dt = now - prevT;
          if (Math.abs(dx) > 0.16 && dt < 500) {
            onGesture(dx > 0 ? 'swipe-right' : 'swipe-left'); lastFire = now; prevX = null;
          }
        }
        prevX = x; prevT = now;
        var g = classify(lm);
        if (g && now - lastFire > 650) { onGesture(g); lastFire = now; }
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
  return { stop: function () { running = false; try { hand.close(); } catch (e) {} } };
}
