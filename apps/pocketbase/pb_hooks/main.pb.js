/// <reference path="../pb_data/types.d.ts" />

require(`${__hooks}/bootstrap.js`);

// PocketBase re-evaluates route callbacks outside this file's scope.
// Each callback therefore loads the router module itself and carries its key inline.
const __routes = require(`${__hooks}/routes.js`).routeList;
const __routesFile = JSON.stringify(`${__hooks}/routes.js`);

for (let __i = 0; __i < __routes.length; __i++) {
  const __item = __routes[__i];
  const __fn = eval(
    "(function(e){ return require(" + __routesFile + ").dispatch(" + JSON.stringify(__item.key) + ", e) })",
  );
  routerAdd(__item.method, __item.path, __fn);
}

function __cron(name) {
  return eval(
    "(function(){ return require(" + __routesFile + ").dispatch(" + JSON.stringify(name) + ") })",
  );
}

cronAdd("maintenance", "15 * * * *", __cron("cron:maintenance"));
cronAdd("reminders", "30 4 * * *", __cron("cron:reminders"));
cronAdd("rings", "40 3 * * *", __cron("cron:rings"));
cronAdd("backup", "10 19 * * *", __cron("cron:backup"));
