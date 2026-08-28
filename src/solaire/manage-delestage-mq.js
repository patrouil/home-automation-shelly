//
let CONFIG = {
  debug: true,
  POWER_EVENT: "em",
  STATUS_URL: "Status.RUNNING",
  NORMAL : "normal",
  OVERLOAD : "overload",
  MQTT_STATUS_TOPIC: "home/energy/monitor",

  // no more than 4 entries due to shelly limitation
  high_limit: [
    {
      "limit": 14000.0,
      "Xurl": "http://192.168.3.38/script/1/delestage?value=true",
      "off": {
        "shellypro3-chaudiere/query/overload": "true",
        "home/energy/monitor/chaudiere": "overload"
      },
      "on": {
        "shellypro3-chaudiere/query/overload": "false",
        "home/energy/monitor/chaudiere": "normal"
      },
      "state" : "normal",
    },
    {
      "limit": 15000.0,
      "Xurl": "http://192.168.3.44/api/set?amp=6",
      "off": {
        "go-eCharger/229785/amp": "6",
        "home/energy/monitor/carplug": "overload"
      },
      "on": {
        "go-eCharger/229785/amp": "6",
        "home/energy/monitor/carplug": "normal"
      },
      "state" : "normal",
    }],
  // half of max power
  reset_low_limit: 7500.0,
  last_consumption: 0.0,
  max_consumption: 0.0,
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


function send_mq(pairs) {
  logger(pairs, CONFIG.LOG_DEBUG)
  if (!MQTT.isConnected()) return;
  keys = Object.keys(pairs)
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    payload = pairs[k];
    MQTT.publish(k, payload, 0, true)
  }
}


function send_status(subtopic, value, retain) {
  t = CONFIG.MQTT_STATUS_TOPIC + "/" + subtopic
  v = "" + value; // convert to string
  MQTT.publish(t, v, 0, retain);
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

function _to_normal(p) {

  for (let i = 0; i < CONFIG.high_limit.length; i++) {
    s = CONFIG.high_limit[i].state;
    if (is_def(s) && s !== CONFIG.NORMAL) {
      v = CONFIG.high_limit[i].on;
      logger(v, "DEBUG");
      if (is_def(v)) send_mq(v);
      CONFIG.high_limit[i].state = CONFIG.NORMAL;
    }
  }
}

function _reduce_usage(p) {

  for (let i = 0; i < CONFIG.high_limit.length; i++) {

    if (p >= CONFIG.high_limit[i].limit) {
      logger("trigger limit on " + p, "DEBUG");
      logger(CONFIG.high_limit[i], "DEBUG");
      if (is_def(CONFIG.high_limit[i].url)) url_pop(CONFIG.high_limit[i].url);
      if (is_def(CONFIG.high_limit[i].off)) send_mq(CONFIG.high_limit[i].off);
      CONFIG.high_limit[i].state = CONFIG.OVERLOAD;
    }
  }
}

function statusHandler(status_ntf) {
  if ((status_ntf.name === CONFIG.POWER_EVENT)) {
    if (!is_def(status_ntf.delta)) return;

    let p = status_ntf.delta.total_act_power;
    CONFIG.last_consumption = p

    send_status("last_consumption", p, false);
    // if below trigger return to normal operation
    if (p < CONFIG.reset_low_limit) {
      _to_normal(p)
    }
    else {
      // if power above trigger check if limit reached.
      _reduce_usage(p)
    }
    if ( p > CONFIG.max_consumption) {
      CONFIG.max_consumption = Math.max(CONFIG.max_consumption, p);
      send_status("max_consumption", CONFIG.max_consumption, true);

      logger(["max power is " , CONFIG.max_consumption], "DEBUG")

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
