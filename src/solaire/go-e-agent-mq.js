let CONFIG = {
  debug : true,
  LOG_DEBUG : "DEBUG",
  LOG_ERROR : "ERROR",
  LOG_INFO  : "INFO",
  STATUS_URL: "Status.RUNNING",

  MQTT_ENERGY_STATUS_TOPIC : "home/energy/status/power_available",
  MQTT_AGENT_EGO : "home/agent/go-e",

  COMMAND_EVENING : "evening",
  COMMAND_MORNING : "morning",
  COMMAND_ON : "on",
  COMMAND_OFF : "off",

  MIN_AMP : 6,
  DEFAULT_AMP : 6,
  MAX_AMP : 10,
  WATT_PER_AMP : 230.0 * 3.0,

  EGO_MORNING_MQ: {    "go-eCharger/229785/frc/set": "1",
    "go-eCharger/229785/psm/set": "0",
    "go-eCharger/229785/amp/set": "7"},
  // 10 amp auto phase
  // psm 0 auto 1 mono 2 triphase
  // frc 0 auto 1 off 2 ON. charge mode
  EGO_EVENING_MQ : {    "go-eCharger/229785/frc/set": "0",
    "go-eCharger/229785/psm/set": "0",
    "go-eCharger/229785/amp/set": "10"},

  EGO_ACTIVATE : {
    "go-eCharger/229785/psm/set": "0",
    "go-eCharger/229785/frc/set": "2"},
  EGO_PAUSE : {    "go-eCharger/229785/frc/set": "1"},
  EGO_SET_AMP :    "go-eCharger/229785/amp/set" ,
};

let RUNNING = {
  // MQ management
  mq_queue: Array(4),
  mq_index_low: 0,
  mq_index_high: 0,
  mq_index_max: 0,

  current_amp : null,
  last_power_avail : null,
  last_command : null,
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

function mq_push(mq_pairs) {
  if (is_null(mq_pairs)) return;
  if (RUNNING.mq_index_high >= RUNNING.mq_queue.length) {
    logger("too long MQ queue", CONFIG.LOG_ERROR);
    return;
  } // limit queue size.
  RUNNING.mq_queue[RUNNING.mq_index_high++] = mq_pairs;
  RUNNING.mq_index_max = Math.max(RUNNING.mq_index_max, RUNNING.mq_index_high);
}

function mq_pop() {
  if (RUNNING.mq_index_low >= RUNNING.mq_index_high)  {
    logger("empty MQ queue", CONFIG.LOG_ERROR);
    return false;
  }
  let mq_pairs = RUNNING.mq_queue[RUNNING.mq_index_low];
  RUNNING.mq_queue[RUNNING.mq_index_low] = null;
  RUNNING.mq_index_low++;
  if (RUNNING.mq_index_low >= RUNNING.mq_index_high) {
    RUNNING.mq_index_low = 0;
    RUNNING.mq_index_high = 0;
  }
  keys = Object.keys(mq_pairs);
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    payload = mq_pairs[k];
    logger(["publish", k, "=",payload], CONFIG.LOG_DEBUG);

    MQTT.publish(k, payload.toString(), 0, false);
  }
  return true;
}

function is_def(x) {
  return (x !== "undefined");
}

function is_null(x) {
  return (x == null);
}

/* for debug purpose
curl 'http://192.168.3.225/script/1/Status.RUNNING'
memory check
curl 'http://192.168.3.225/rpc/Script.GetStatus?id=1'
 */
function _handleStatutRUNNING(request, response) {
  // console.log(request);

  let responseCode = 200;
  let responseBody = JSON.stringify(RUNNING, null, 4);

  response.code = responseCode;
  response.body = responseBody;
  response.send();
}

function _set_amp_level(amp) {
  logger(["set amp to ", amp], CONFIG.LOG_INFO);

  //if ( amp == RUNNING.current_amp) {
  //  return;
  //}
  RUNNING.current_amp = amp;
  let k = {};
  k[CONFIG.EGO_SET_AMP] = RUNNING.current_amp;
  //logger(["set amp  is ", k], CONFIG.LOG_INFO);
  mq_push( k);
  mq_pop();
}

function _store_status(topic, payload) {
  logger(["status is ", topic, payload], CONFIG.LOG_INFO);

  if ( RUNNING.last_command !== CONFIG.COMMAND_ON)
    return;

  RUNNING.last_power_avail = payload;
  if ( payload > 0 ) {
    a = payload / CONFIG.WATT_PER_AMP;
    if ( a > 1.0 ) {
      amp = Math.min(RUNNING.current_amp + 1, CONFIG.MAX_AMP);
      _set_amp_level(amp);
    }
  }
  else if ( payload < 0 ) { // I know this is stupid
    amp = Math.max(RUNNING.current_amp -1, CONFIG.MIN_AMP);
    _set_amp_level(amp);
  }
}

function _handle_command(topic, payload) {
  logger(["command is ", payload], CONFIG.LOG_INFO);
  m = payload

  if ( m === CONFIG.COMMAND_MORNING) {
    mq_push(CONFIG.EGO_MORNING_MQ);
  }
  else if ( m === CONFIG.COMMAND_EVENING) {
    mq_push(CONFIG.EGO_EVENING_MQ);
  }
  else if ( m === CONFIG.COMMAND_ON) {
    mq_push(CONFIG.EGO_ACTIVATE);
    _set_amp_level(CONFIG.DEFAULT_AMP);
  }
  else if ( m === CONFIG.COMMAND_OFF) {
    mq_push(CONFIG.EGO_PAUSE);
  }
  RUNNING.last_command = payload;
  mq_pop();
}

function boot() {
  //MQTT.subscribe(CONFIG.MQTT_ENERGY_STATUS_TOPIC, _store_status);
  MQTT.subscribe(CONFIG.MQTT_AGENT_EGO, _handle_command);
  HTTPServer.registerEndpoint(CONFIG.STATUS_URL, _handleStatutRUNNING);

  logger("let rock", "INFO");
}

boot();
