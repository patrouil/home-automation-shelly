//
let CONFIG = {
  debug : true,
  POWER_EVENT: "em",
  STATUS_URL : "Status.RUNNING",

  // no more than 4 entries due to shelly limitation
  high_limit : [
    {
      "limit": 14000.0,
      "url": "http://192.168.3.38/script/1/delestage?value=true"
    },
    {
      "limit": 15000.0,
      "url": "http://192.168.3.44/api/set?amp=6"
    } ],

    reset_low_limit : 4000.0,
    last_consumption : 0.0,
    max_consumption : 0.0,
}

function logger(message, prefix) {
  //exit if the debug isn't enabled
  if (!CONFIG.debug) {
    return;
  }
  let finalText = "";
  //if the message is list loop over it
  if (Array.isArray(message)) {
    for (let i = 0; i < message.length; i++) {
      finalText = finalText + " " + JSON.stringify(message[i]);
    }
  } else {
    finalText = JSON.stringify(message);
  }
  //the prefix must be string
  if (typeof prefix !== "string") {
    prefix = "";
  } else {
    prefix = prefix + ":";
  }
  console.log(prefix, finalText);
}

function _handleStatusRUNNING(request, response) {
  // console.log(request);

  let responseCode = 200;
  let responseBody = JSON.stringify(CONFIG, null, 4);

  response.code = responseCode;
  response.body = responseBody;
  response.send();
}

function url_pop(_url) {
  Shelly.call(
    "HTTP.GET",
    {url: _url},
    function (response, error_code, error_message) {
      if (error_code !== 0) {
        logger(error_message, _url);
      }
    }
  );
  return true;
}

function is_def(x) {
  return (x !== "undefined");
}

function statusHandler(status_ntf) {
  if ((status_ntf.name === CONFIG.POWER_EVENT)) {
    if (!is_def(status_ntf.delta)) return;

    let p = status_ntf.delta.total_act_power;
    CONFIG.last_consumption = p
    if ( p < CONFIG.reset_low_limit) {
      CONFIG.max_consumption = 0.0
    }
    else {
      if ( p > CONFIG.max_consumption) CONFIG.max_consumption = p;
      logger("max power is " + CONFIG.max_consumption, "DEBUG")

      for ( let i = 0; i < CONFIG.high_limit.length; i++) {
        if ( p >= CONFIG.high_limit[i].limit ) {
          logger("trigger limit on "  + p ,"DEBUG")
          logger(CONFIG.high_limit[i], "DEBUG")
          url_pop(CONFIG.high_limit[i].url)
        }
      }
    }
  }
}

function boot() {

  // start handler
  Shelly.addStatusHandler(statusHandler);
  HTTPServer.registerEndpoint(CONFIG.STATUS_URL, _handleStatusRUNNING);

  logger("let rock", "INFO")
}

boot();
