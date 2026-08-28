let CONFIG = {
  debug: false,

  PRESENCE_RATIO: 2.0,  // for each kW on solar prod take (N-1)% from grid.
  ABSENCE_RATIO: 1.0,  // only the solar production no grid kW.

  MIN_ACTION_INTERVAL_MSEC: 3 * 60 * 1000, // avoid too freq changes on physical appliances.
  MIN_ALLOC_INTERVAL_MSEC: 10 * 1000,  // related to cons history. Let say 5 sec per history size.

  MQTT_LINKY_TOPIC: "linky/consumption",
  MQTT_SOLAR_TOPIC: "solar/production",

  LOG_DEBUG : "DEBUG",
  LOG_ERROR : "ERROR",
  LOG_INFO  : "INFO",
  // JSON KEYS from CONFIG.devices.
  allowed_settings : {
    POWER_KEY: "power",
    NAME_KEY: "name",
    ON_URL_KEY: "on_url",
    OFF_URL_KEY: "off_url",
    ON_MQ: "on_mq",
    OFF_MQ: "off_mq"
  },

  MQTT_STATUS_TOPIC: "home/energy/status",
  MQTT_DEVICE_TOPIC: "home/energy/appliance",
  MQTT_PRESENCE_TOPIC: "home/presence",
  MQTT_PERIOD_TOPIC: "home/period",


  // sorted by activation priority
  // WARNING avoid to have more than 10 devices.
  // a script has a 25K memory limit.
  devices: [
    {
      "name": "fridge",
      "power": 80,
      "Xon_url": "http://192.168.4.153/rpc/Switch.Set?id=0&on=true",
      "off_url DONE BY TIMER AT 4 PM": "http://192.168.4.153/rpc/Switch.Set?id=0&on=false",
      "on_mq": {"shellyplusplugs-frigo/command/switch:0": "on"}
    },
    {
      "name": "chauffe eau",
      "power": 2000,
      "Xon_url": "http://192.168.4.152/rpc/Switch.Set?id=0&on=true",
      "Xoff_url": "http://192.168.4.152/rpc/Switch.Set?id=0&on=false",
      "on_mq": {"shellypro1-ecs/command/switch:0": "on"},
      "off_mq": {"shellypro1-ecs/command/switch:0": "off"}
    },
    {
      "name": "chauffage",
      "power": 2400,
      "Xon_url": "http://192.168.4.155/rpc/Switch.Set?id=2&on=true",
      "Xoff_url": "http://192.168.4.155/rpc/Switch.Set?id=2&on=false",
      "on_mq": {"shellypro3-chaudiere/command/switch:2": "on"},
      "off_mq": {"shellypro3-chaudiere/command/switch:2": "off"}
    },
    {
      "name" : "go-e agent",
      "power" : 1900,
      "on_mq" : { "home/agent/go-e": "on"},
      "off_mq" : { "home/agent/go-e": "off"}
    }
  ],
  // systems events.
  POWER_EVENT: "em",
  SCRIPT_EVENT: "script",
  // scripts events.
  MORNING_EVENT: "morning",
  EVENING_EVENT: "evening",
  DO_ALLOCATION_EVENT: "allocation",
  PRECISION_WATT: 100.0,

  // 8 amp auto phase. Force stop at boot.
  // single phase psm
  // max map limit amp
  // phase swith mode psm  auto=0
  // force state frc (on off auto)
  // EGO_MORNING_URL: "http://192.168.4.154/api/set?amp=8&frc=1",
  // "go-eCharger/229785/frc/set": "1",
  // "go-eCharger/229785/amp/set": "6"
  EGO_MORNING_MQ: {   "home/agent/go-e" : "morning",
               },
  // 10 amp auto phase
  // EGO_EVENING_URL: "http://192.168.4.154/api/set?amp=12&frc=0",
  // "go-eCharger/229785/frc/set": "0",
  //                   "go-eCharger/229785/amp/set": "10"
  EGO_EVENING_MQ : {   "home/agent/go-e" : "evening",
    },
  // URL HANDLER
  STATUS_URL: "Status.RUNNING",

  PRESENCE_MIN_VALUE_MN: (24 - 12) * 60,
};

let RUNNING = {
  presence: null,
  period: null,
  last_alloc_timestamp: 0,

  // histo for average.

  // URL management
  url_queue: Array(CONFIG.devices.length),
  url_error: null,
  url_index_low: 0,
  url_index_high: 0,
  url_index_max: 0,

  // MQ management
  mq_queue: Array(CONFIG.devices.length),
  mq_index_low: 0,
  mq_index_high: 0,
  mq_index_max: 0,

  devices: Array(CONFIG.devices.length),

  energy_production: 0.0,
  energy_consumption: 0.0,

  consumption_limit: 0.0,
  last_power_avail: 0.0,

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

function send_status(subtopic, value, retain) {
  logger(["send status ", subtopic], CONFIG.LOG_DEBUG);

  t = CONFIG.MQTT_STATUS_TOPIC + "/" + subtopic;
  payload = JSON.stringify(value);

  MQTT.publish(t, payload, 0, retain);
}

function send_device_mq(run_dev) {
  //logger(["send device ", run_dev.index], CONFIG.LOG_DEBUG);

  var payload = JSON.stringify(run_dev);
  var topic = CONFIG.MQTT_DEVICE_TOPIC + "/" + run_dev.index;
  MQTT.publish(topic, payload, 0, true);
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
  if (RUNNING.mq_index_low >= RUNNING.mq_index_high)
    return false;
  let mq_pairs = RUNNING.mq_queue[RUNNING.mq_index_low];
  RUNNING.mq_queue[RUNNING.mq_index_low] = null;
  RUNNING.mq_index_low++;
  if (RUNNING.mq_index_low >= RUNNING.mq_index_high) {
    RUNNING.mq_index_low = 0;
    RUNNING.mq_index_high = 0;
    logger("empty MQ queue", CONFIG.LOG_INFO);
  }

  keys = Object.keys(mq_pairs);
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    payload = mq_pairs[k];
    MQTT.publish(k, payload, 0, false);
  }
  return true;
}

function url_push(_url) {
  if (is_null(_url)) return;
  if (RUNNING.url_index_high >= RUNNING.url_queue.length) {
    logger("too long url queue", CONFIG.LOG_ERROR);
    return;
  } // limit queue size.
  RUNNING.url_queue[RUNNING.url_index_high++] = _url;
  RUNNING.url_index_max = Math.max(RUNNING.url_index_max, RUNNING.url_index_high);
}

function url_pop() {
  if (RUNNING.url_index_low >= RUNNING.url_index_high)
    return false;
  let _url = RUNNING.url_queue[RUNNING.url_index_low];
  RUNNING.url_queue[RUNNING.url_index_low] = null;
  RUNNING.url_index_low++;
  if (RUNNING.url_index_low >= RUNNING.url_index_high) {
    RUNNING.url_index_low = 0;
    RUNNING.url_index_high = 0;
    logger("empty url queue", CONFIG.LOG_INFO);
  }
  Shelly.call(
    "HTTP.GET",
    {url: _url},
    function (response, error_code, error_message) {
      if (error_code !== 0) {
        logger(error_message, _url);
        RUNNING.url_error = error_message;
        url_push(_url);
      }
    }
  );
  return true;
}

function is_eligible(run_dev, power) {
  if (run_dev.state) return false;
  let conf_dev = CONFIG.devices[run_dev.index];
  return (conf_dev.power <= power);
}

function is_def(x) {
  return (x !== "undefined");
}

function is_null(x) {
  return (x == null);
}

function add_active_device(run_dev) {
  let t = Date.now();
  if ((run_dev.timestamp + CONFIG.MIN_ACTION_INTERVAL_MSEC > t))
    return false;
  let conf_dev = CONFIG.devices[run_dev.index];
  logger(["activate " , conf_dev.name], CONFIG.LOG_INFO);
  run_dev.state = true;  // lock early
  run_dev.timestamp = t;
  run_dev.on_time = Date(t).toString();
  if (is_def(conf_dev.on_url))
    url_push(conf_dev.on_url);
  if (is_def(conf_dev.on_mq))
    mq_push(conf_dev.on_mq);
  send_device_mq(run_dev);
  return true;
}

function remove_active_device(run_dev) {
  let t = Date.now();
  if ((run_dev.timestamp + CONFIG.MIN_ACTION_INTERVAL_MSEC > t))
    return false;
  let conf_dev = CONFIG.devices[run_dev.index];
  logger(["release " ,conf_dev.name], CONFIG.LOG_INFO);
  //release late (in event handler).
  run_dev.state = false;
  run_dev.timestamp = t;
  run_dev.off_time = Date(t).toString();
  if (is_def(conf_dev.off_url))
    url_push(conf_dev.off_url);
  if (is_def((conf_dev.off_mq)))
    mq_push(conf_dev.off_mq);
  send_device_mq(run_dev);
  return true;
}

function _allocate_power() {
  let factor = RUNNING.presence ? CONFIG.PRESENCE_RATIO : CONFIG.ABSENCE_RATIO;
  RUNNING.consumption_limit = RUNNING.energy_production * (factor - 1);
  RUNNING.last_power_avail = RUNNING.consumption_limit - RUNNING.energy_consumption;

  send_status("power_available", RUNNING.last_power_avail , false);
  send_status("consumption_limit", RUNNING.consumption_limit, false);

logger(["_allocate_power power avail ", RUNNING.last_power_avail], CONFIG.LOG_DEBUG);
  let t = Date.now();
  if ((RUNNING.last_alloc_timestamp + CONFIG.MIN_ALLOC_INTERVAL_MSEC) > t) {
    return;
  }
  if (RUNNING.energy_consumption < RUNNING.consumption_limit) {
    logger(["activation on limit " , RUNNING.consumption_limit], CONFIG.LOG_INFO);
    for (let i = 0; i < RUNNING.devices.length; i++) {
      let run_dev = RUNNING.devices[i];

      if (is_eligible(run_dev, RUNNING.last_power_avail)) {
        logger(run_dev, "INFO");
        RUNNING.last_alloc_timestamp = t;
        if (add_active_device(run_dev)) {
          break;
        }
        // device rejected. If presence allocate per priority (no loop)
        // otherwise allocate best fit (loop)
        else if (RUNNING.presence) {
          break;
        }
      }
    }
  } else if (RUNNING.energy_consumption > RUNNING.consumption_limit) {
    logger(["release ", RUNNING.last_power_avail], CONFIG.LOG_INFO);
    for (let i = RUNNING.devices.length - 1; i >= 0; i--) {
      let run_dev = RUNNING.devices[i];
      if (run_dev.state) {
        RUNNING.last_alloc_timestamp = t;
        logger(run_dev, CONFIG.LOG_DEBUG);
        if (remove_active_device(run_dev))
          break;
      }
    }
  }
}

function _sunrise_handler() {
  logger("_sunrise handler", CONFIG.LOG_INFO);
  if (  is_def(CONFIG.EGO_MORNING_URL))
    url_push(CONFIG.EGO_MORNING_URL);
  if (  is_def (CONFIG.EGO_MORNING_MQ) )
    mq_push(CONFIG.EGO_MORNING_MQ);
  // resync history values
  RUNNING.period = "day";
}

function _sunset_handler() {
  logger("_sunset_handler", CONFIG.LOG_INFO);
  for (let i = 0; i < RUNNING.devices.length; i++) {
    let run_dev = RUNNING.devices[i];
    if (run_dev.state === true)
      remove_active_device(run_dev);
    send_device_mq(run_dev);
  }
  if (  is_def (CONFIG.EGO_EVENING_URL) )
    url_push(CONFIG.EGO_EVENING_URL);
  if (  is_def (CONFIG.EGO_EVENING_MQ) )
    mq_push(CONFIG.EGO_EVENING_MQ);
  RUNNING.period = "night";
}

function _store_production_value(topic, payload) {
    logger(["production is ", payload], CONFIG.LOG_INFO);
  m = JSON.parse(payload);
  prod_val = m.prevision;
  prod_val = is_null(prod_val) ? 0.0 : prod_val;

  let previous_prod = RUNNING.energy_production;

  RUNNING.energy_production = prod_val
  send_status("energy_production", RUNNING.energy_production, false);
}

function _store_consumption_value(topic, payload) {
  if (CONFIG.debug)
    logger(["consumption is ", payload], CONFIG.LOG_INFO);
  m = JSON.parse(payload);
  conso_val = m.prevision;
  conso_val = is_null(conso_val) ? 0.0 : conso_val;
  RUNNING.energy_consumption = conso_val;
  send_status("energy_consumption", RUNNING.energy_consumption, false);

  Shelly.emitEvent(CONFIG.DO_ALLOCATION_EVENT, null);
}

function _getPresence_status(topic, payload) {
  if (is_def(payload)) {
    RUNNING.presence = (payload > CONFIG.PRESENCE_MIN_VALUE_MN);
    send_status("presence", RUNNING.presence, false);
  }
}

function _getPeriod_status(topic, payload) {
  logger(["period is ", payload], CONFIG.LOG_INFO);

  if (is_def(payload)) {
    RUNNING.period = payload;
    if ( RUNNING.period === "day" )
      _sunrise_handler();
    else if ( RUNNING.period === "night")
      _sunset_handler()
  }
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

function eventDispatchHandler(event, ud) {
  if (is_def(event.name) && (event.name === CONFIG.SCRIPT_EVENT)) {
    let script_name = event.info.event;
    // let user_data = event.info.data;
    RUNNING.last_event = script_name;

    if (script_name === CONFIG.DO_ALLOCATION_EVENT) {
      _allocate_power();
    }
    url_pop();
    mq_pop();
  }
}

function boot() {
  for (let i = 0; i < RUNNING.devices.length; i++) {
    let conf_dev = CONFIG.devices[i]
    let entry = {
      "name": conf_dev.name,
      "power": conf_dev.power,
      "state": false,
      "timestamp": 0,
      "index": i
    };
    RUNNING.devices[i] = entry;
    send_device_mq(entry);
  }
  // start handler
  Shelly.addEventHandler(eventDispatchHandler, null);
  HTTPServer.registerEndpoint(CONFIG.STATUS_URL, _handleStatutRUNNING);

  MQTT.subscribe(CONFIG.MQTT_SOLAR_TOPIC, _store_production_value);
  MQTT.subscribe(CONFIG.MQTT_LINKY_TOPIC, _store_consumption_value);
  MQTT.subscribe(CONFIG.MQTT_PRESENCE_TOPIC, _getPresence_status);
  MQTT.subscribe(CONFIG.MQTT_PERIOD_TOPIC, _getPeriod_status);

  logger("let rock", "INFO");
}

boot();
