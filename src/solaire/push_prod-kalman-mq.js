//
//
// calculation base on Kalman filter described here
// https://kalmanfilter.net/alphabeta.html
// https://fr.wikipedia.org/wiki/Filtre_de_Kalman
// https://kalmanfilter.net/kalman1d.html#ex5
//
//  ^x(n,n) = ^x(n, n-1)+ K(n)* (zn-^x(n, n-1)
//
//
let CONFIG = {
  debug: true,

  // systems events.
  POWER_EVENT: "em",
  SCRIPT_EVENT: "script",
  // scripts events.

  // 8 amp single phase
  PUSH_URL: null,
  // "http://192.168.4.150/script/1/RUNNING.Webhook?production=",
  //MQTT_TOPIC : "linky/consumption",
  MQTT_TOPIC: "solar/production",
  // URL HANDLER
  STATUS_URL: "Status.RUNNING",
  PRECISION_WATT: 0.1,
  HISTO_DEPTH: 40, // target a 5mn duration during daylight
  // K: 0.1, // 10% variation
  Q : 0.05, // process noise (random value seen in literature)
  R : 5, // Shelly PRO EM ahs a max measure error of 5%
};

let RUNNING = {
  timestamp: 0,

  previous_prevision: 1.0,
  last_prevision: 1.0,
  instant_measure: 1.0,
  max_measure: 1.0,
  Q : 0.5, // (delta measure / max measure)
  K : 0,
  P : 1, // estimated covariance
};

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


function is_def(x) {
  return (x !== "undefined");
}

function is_null(x) {
  return (x == null);
}

function url_send(_url) {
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

function mqtt_send() {

  msg = {
    "measure": RUNNING.instant_measure,
    "prevision": RUNNING.last_prevision,
    "RUNNING" : RUNNING,
  }
  if (!MQTT.isConnected()) return;
  MQTT.publish(CONFIG.MQTT_TOPIC, JSON.stringify(msg));
}


function _handleStatusRUNNING(request, response) {
  // console.log(request);
  let responseCode = 200;
  let responseBody = JSON.stringify(RUNNING, null, 4);

  response.code = responseCode;
  response.body = responseBody;
  response.send();
}

function _store_production_value(prod_val) {
  // init system avoir zero divide
  if ( is_null(RUNNING.last_prevision ) ) RUNNING.last_prevision = 1.0;
  RUNNING.previous_prevision = (RUNNING.last_prevision === 0.0) ? 1.0 : RUNNING.last_prevision

  // estimation based on Kalman filter with K = constant
  RUNNING.max_measure = Math.max(RUNNING.max_measure, prod_val);
  RUNNING.Q = Math.abs((prod_val - RUNNING.previous_prevision)/  RUNNING.previous_prevision);
  RUNNING.P += RUNNING.Q;
  RUNNING.K = RUNNING.P / (RUNNING.P+CONFIG.R);
  prev = RUNNING.previous_prevision + RUNNING.K * (prod_val - RUNNING.previous_prevision);
  RUNNING.P *= (1-RUNNING.K);
  // final values
  RUNNING.instant_measure = Math.round(prod_val / CONFIG.PRECISION_WATT) * CONFIG.PRECISION_WATT;
  RUNNING.last_prevision = Math.round(prev / CONFIG.PRECISION_WATT) * CONFIG.PRECISION_WATT;
  // if (!is_null(prev)) RUNNING.previous_prevision = prev;
  RUNNING.last_offset = RUNNING.last_prevision - RUNNING.instant_measure;

  if (CONFIG.debug) {
    logger(["measure is ", prod_val, "estimation is ", prev], "INFO");
    logger(["K is ", RUNNING.K, "P is ", RUNNING.P], "INFO");
  }
}

function build_url() {
  return CONFIG.PUSH_URL + RUNNING.instant_measure + '&estimated=' + RUNNING.last_prevision
}

function eventDispatchHandler(event, ud) {
  let _url;
  if ((event.name === CONFIG.POWER_EVENT)) {
    logger([event], "DEBUG");
    if (!is_def(event.delta)) return;
    let p = event.delta.total_act_power;

    if ( ! is_null(p))
      _store_production_value(p)

    if (!is_null(CONFIG.PUSH_URL)) {
      _url = build_url()
      url_send(_url);
    }
    if (!is_null(CONFIG.MQTT_TOPIC))
      mqtt_send();
  }
}

function boot() {
  // start handler
  Shelly.addStatusHandler(eventDispatchHandler);
  HTTPServer.registerEndpoint(CONFIG.STATUS_URL, _handleStatusRUNNING);
  RUNNING.timestamp = Date.now();
  logger("let rock", "INFO")
}

boot();
