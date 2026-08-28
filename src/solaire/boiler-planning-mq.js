//
// Ce script recois a intervalle régulier une requete Webhook
// qui indique le "delais" de presence.
// si ce "delais" descend en dehors de PRESENCE LIMIT MLIN
// alors l'entre de scheduleur No 3 est desactive.
// dans le cas contrairevelle est activé.
// Sur votre shelly PRO 1 il faut definir des entree de scheduleur de la facon suivante
// Entree 3 : Allumer le relais au debut des heures creuses.
// Entre 4 : etindre le relai a la fin des heures creuses.
//
// le but est de piloter un ballon d'eau chaude ekectrique pendant les heures creuses.
// mais il n'y a pas de presence alors ne pas activer le ballon.
//

let CONFIG = {
  debug:true,

  MQTT_PRESENCE_TOPIC: "home/presence",

  ON_TASK_URL : "http://192.168.4.152/rpc/Schedule.Update?id=3&enable=true",
  OFF_TASK_URL : "http://192.168.4.152/rpc/Schedule.Update?id=3&enable=false",

  // RPC over MQTT not working
  MYSELF_TOPIC : "shellypro1-ecs",
  ON_TASK_ARGS : {
    "id" : 12,
    "src" : "shellypro1-ecs/query",
    "method" : "Schedule.Update",
    "params" : {
        "id" : 3,
      "enable" : "true"}
  },
  OFF_TASK_ARGS : {
    "id" : 12,
    "src" : "shellypro1-ecs/query",
    "method" : "Schedule.Update",
    "params" : {
      "id" : 3,
      "enable" : "false"}
  },

  PRESENCE_LIMIT_MIN : (24-8)*60
};

let RUNNING = {
  presence : null,
};

function is_def(x) {
  return (x !== "undefined");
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

function _start_stop_tasks() {
  let _url = RUNNING.presence ? CONFIG.ON_TASK_URL : CONFIG.OFF_TASK_URL;
  Shelly.call(
    "HTTP.GET",
    { url: _url },
    function (response, error_code, error_message) {
      if (error_code !== 0) {
        logger( error_message, _url);
      }
    }
  );
}

function _getPresence_status(topic, payload) {
  if (is_def(payload)) {
    p = (payload > CONFIG.PRESENCE_LIMIT_MIN);
    if ( p !== RUNNING.presence) {
      RUNNING.presence = (payload > CONFIG.PRESENCE_LIMIT_MIN);
      _start_stop_tasks();
    }
  }
}

function boot() {
  MQTT.subscribe(CONFIG.MQTT_PRESENCE_TOPIC, _getPresence_status)
}

boot();
