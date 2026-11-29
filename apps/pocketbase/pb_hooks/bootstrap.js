/// <reference path="../pb_data/types.d.ts" />

onBootstrap((e) => {
  e.next();
  try {
    const settings = $app.settings();
    settings.meta.appName = "СпецТехника";
    const appUrl = $os.getenv("APP_URL");
    if (appUrl) settings.meta.appURL = appUrl;
    settings.logs.logIP = false;
    settings.logs.logAuthId = false;
    settings.logs.maxDays = 14;
    settings.rateLimits.enabled = true;
    settings.trustedProxy.headers = ["X-Forwarded-For"];
    settings.trustedProxy.useLeftmostIP = true;
    $app.save(settings);
  } catch (err) {
    console.log("bootstrap settings skipped");
  }
});
