#include "HX711.h"
#include <ESP32Servo.h>
#include <Wire.h>
#include <RTClib.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <esp_random.h>
#include <time.h>
#include <esp_task_wdt.h>

// =====================================================================
// SmartVet automatic feeder (ESP32 + HX711 load cell + servo + DS3231 RTC)
//
// Finalized firmware. Connects to the SmartVet veterinary system:
//   * Pulls the feeding plan (schedules) from the veterinary server.
//       GET  <scheduleUrl>            (device-authenticated, X-Device-Token)
//   * Reports every feeding event back to the veterinary system.
//       POST <serverUrl>              (device-authenticated, X-Device-Token)
//   * Honors tare requests: serial 't', or a tare requested from the
//     veterinary system (tareRequested flag) which resets the load cell
//     to 0.0 g.
//
// Serial commands (115200 baud):
//   'f' / 'F'  -> manual feed now
//   't' / 'T'  -> tare scale (reset current weight to 0.0 g)
// =====================================================================

// --- Forward declarations ---
void setup();
void loop();
void saveLastMinute(int minute);
void feedPet(float targetGrams, const String& sourceType, const String& scheduleId);
void sendToServer(float requestedGrams, float dispensedGrams,
                  const String& sourceType, const String& scheduleId,
                  const String& startedAt, const String& completedAt);
void setFeedTime(const String& hm, int& hour12, bool& isPm, int& minute);
void fetchSchedules();
int  parseSchedules(const String& payload);
String getCurrentScheduleId();
String nowUtcString(RTC_DS3231& rtc);
void tareScale(const String& origin);
float readWeightGrams(int samples);

// ============== NETWORK ==============
const char* ssid = "SmartVet";
const char* password = "123456789";
const char* deviceToken = "f68a5ee660837205c82a1b70db4c1570d80b810151859efdaa1bbc7ef9441ac6";

// ============== SERVER (SmartVet veterinary system) ==============
const char* serverUrl    = "https://smartvet-3yqh.onrender.com/api/clinic/feeding-events";
const char* scheduleUrl  = "https://smartvet-3yqh.onrender.com/api/iot/feeding-schedules";
const char* petId        = "6af8af1b94390fc62b21c969";
const char* deviceId     = "6b0dae515f43a4c2b72c450b";

// ============== LOAD CELL ==============
const int LOADCELL_DOUT_PIN = 16;
const int LOADCELL_SCK_PIN  = 17;
const float calibration_factor = -524.76;
HX711 scale;

// ============== SERVO ==============
const int SERVO_PIN  = 13;
const int STOP_ANGLE = 90;
const int SPIN_RIGHT = 180;
const int SPIN_LEFT  = 60;
Servo feederServo;

// ============== RTC ==============
RTC_DS3231 rtc;

// ============== MEMORY ==============
Preferences preferences;
int lastFeedMinute = -1;

// ============== DISPENSING ==============
const float MANUAL_FEED_GRAMS      = 50.0f;   // manual feed target
float currentTargetGrams = 0.0f;

// ============== SCHEDULE ==============
#define SCHEDULE_POLL_SEC 30
#define SCHEDULE_RETRY_SEC 5
#define HTTP_TIMEOUT_SEC 65
#define SCHEDULE_HTTP_TIMEOUT_MS 15000
#define MAX_SCHEDULES 8
int scheduleCount = 0;
bool schedulesLoaded = false;
struct FeedingSchedule {
    String id;
    String petId;
    String timeOfDay;
    String feedTimeUtc;
    int daysMask;        // bit d set => feed on day d (0=Sunday..6=Saturday)
    float amountGrams;
    String timezone;
    bool isActive;
    String petName;
};
FeedingSchedule schedules[MAX_SCHEDULES];

String currentScheduleId = "";
String assignedPetId = String(petId);
String lastTriggerKey = "";   // "YYYY-MM-DD HH:MM <scheduleId>" last auto-feed

bool sending = false;
unsigned long lastSchedulePoll = 0;

// ============== SMALL SELF-CONTAINED JSON READER ==============
// No external JSON library required. Tolerant scanner for the known
// SmartVet schedule payload; respects quoted strings and escapes.

int jsonSkipWs(const String& s, int i) {
    int len = (int)s.length();
    while (i < len && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++;
    return i;
}

// `i` points at an opening quote; returns index just past the closing quote.
int jsonSkipString(const String& s, int i) {
    int len = (int)s.length();
    i++; // opening quote
    while (i < len) {
        char c = s[i];
        if (c == '\\') { i += 2; continue; }
        if (c == '"') return i + 1;
        i++;
    }
    return i;
}

bool jsonIsValueDelim(char c) {
    return c == ',' || c == '}' || c == ']' || c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

// `i` points at the start of a JSON value; returns index just past it.
int jsonSkipValue(const String& s, int i) {
    int len = (int)s.length();
    i = jsonSkipWs(s, i);
    if (i >= len) return i;
    char c = s[i];
    if (c == '"') return jsonSkipString(s, i);
    if (c == '{' || c == '[') {
        char open = c;
        char close = (c == '{') ? '}' : ']';
        int depth = 0;
        while (i < len) {
            char ch = s[i];
            if (ch == '"') { i = jsonSkipString(s, i); continue; }
            if (ch == open) depth++;
            else if (ch == close) { depth--; if (depth == 0) return i + 1; }
            i++;
        }
        return i;
    }
    while (i < len && !jsonIsValueDelim(s[i])) i++;
    return i;
}

// Find `key` at nesting depth 0 inside a JSON object string.
// Returns index of the value start, or -1.
int jsonFindTopLevelKey(const String& obj, const String& key) {
    int len = (int)obj.length();
    int i = jsonSkipWs(obj, 0);
    if (i >= len || obj[i] != '{') return -1;
    i++; // inside outermost object
    while (i < len) {
        i = jsonSkipWs(obj, i);
        if (i >= len) return -1;
        if (obj[i] == '}') return -1;
        if (obj[i] == ',') { i++; continue; }
        if (obj[i] != '"') { i++; continue; }

        int keyStart = i + 1;
        int afterKey = jsonSkipString(obj, i);
        String k = obj.substring(keyStart, afterKey - 1);

        i = jsonSkipWs(obj, afterKey);
        if (i >= len || obj[i] != ':') return -1;
        i = jsonSkipWs(obj, i + 1); // value start

        if (k == key) return i;
        i = jsonSkipValue(obj, i);  // skip value; continue to next member
    }
    return -1;
}

String jsonUnescape(const String& in) {
    String out;
    out.reserve(in.length());
    int len = (int)in.length();
    for (int i = 0; i < len; i++) {
        char c = in[i];
        if (c == '\\' && i + 1 < len) {
            char e = in[i + 1];
            if (e == 'n') { out += '\n'; i++; continue; }
            if (e == 'r') { out += '\r'; i++; continue; }
            if (e == 't') { out += '\t'; i++; continue; }
            if (e == 'b') { out += '\b'; i++; continue; }
            if (e == 'f') { out += '\f'; i++; continue; }
            if (e == '/') { out += '/';  i++; continue; }
            if (e == '\\') { out += '\\'; i++; continue; }
            if (e == '"') { out += '"';  i++; continue; }
            if (e == 'u' && i + 5 < len) { out += '?'; i += 5; continue; } // keep it simple
        }
        out += c;
    }
    return out;
}

String jsonGetString(const String& obj, const String& key, const String& def = "") {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0 || i >= (int)obj.length() || obj[i] != '"') return def;
    int end = jsonSkipString(obj, i) - 1; // index of closing quote
    return jsonUnescape(obj.substring(i + 1, end));
}

double jsonGetNumber(const String& obj, const String& key, double def) {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0) return def;
    int len = (int)obj.length();
    int start = i;
    int end = i;
    while (end < len && !jsonIsValueDelim(obj[end])) end++;
    if (end <= start) return def;
    String tok = obj.substring(start, end);
    tok.trim();
    if (tok.length() == 0) return def;
    return (double)tok.toFloat();
}

bool jsonGetBool(const String& obj, const String& key, bool def) {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0) return def;
    if (obj.startsWith("true", i)) return true;
    if (obj.startsWith("false", i)) return false;
    return def;
}

int jsonGetIntArray(const String& obj, const String& key, int* out, int maxCount) {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0 || i >= (int)obj.length() || obj[i] != '[') return 0;
    int len = (int)obj.length();
    int count = 0;
    i++; // inside array
    while (i < len && count < maxCount) {
        i = jsonSkipWs(obj, i);
        if (i >= len || obj[i] == ']') break;
        if (obj[i] == ',') { i++; continue; }
        if (obj[i] == '-' || isDigit(obj[i])) {
            int start = i;
            if (obj[i] == '-') i++;
            while (i < len && isDigit(obj[i])) i++;
            out[count++] = obj.substring(start, i).toInt();
        } else {
            i++;
        }
    }
    return count;
}

String jsonGetObject(const String& obj, const String& key) {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0 || i >= (int)obj.length() || obj[i] != '{') return "";
    int end = jsonSkipValue(obj, i);
    return obj.substring(i, end);
}

// ============== TIME HELPERS ==============

String nowUtcString(RTC_DS3231& rtcRef) {
    // Emit a correct UTC timestamp. The DS3231 (rtcRef) keeps LOCAL time for
    // scheduling; the ESP32 system clock (time()) is synced to UTC via NTP
    // after WiFi connects. We use the system clock when it's valid, else
    // honestly fall back to local time WITHOUT claiming 'Z' (UTC).
    time_t t = time(nullptr);
    if (t >= 1700000000) { // ~2023-11; NTP has synced
        struct tm tmUtc;
        gmtime_r(&t, &tmUtc);
        char buf[25];
        strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &tmUtc);
        return String(buf);
    }
    DateTime now = rtcRef.now();
    char buf[25];
    sprintf(buf, "%04d-%02d-%02dT%02d:%02d:%02d",
            now.year(), now.month(), now.day(),
            now.hour(), now.minute(), now.second());
    return String(buf);
}

// Parse "HH:mm" (what the veterinary server sends as feedTimeUtc), "HHmm",
// or "HH". Outputs 12-hour + AM/PM + minute for the schedule matcher.
void setFeedTime(const String& hm, int& hour12, bool& isPm, int& minute) {
    int h = 0;
    int m = 0;
    int colon = hm.indexOf(':');
    if (colon >= 0) {
        h = hm.substring(0, colon).toInt();
        m = hm.substring(colon + 1).toInt();
    } else {
        int v = hm.toInt();
        if (hm.length() > 2) { m = v % 100; h = v / 100; }
        else                 { h = v;      m = 0; }
    }
    if (h < 0) h = 0;
    if (h > 23) h = 23;
    if (m < 0) m = 0;
    if (m > 59) m = 59;
    minute = m;
    hour12 = h % 12;
    if (hour12 == 0) hour12 = 12;
    isPm = (h >= 12);
}

// ============== SETUP ==============

void setup() {
    delay(1000);
    Serial.begin(115200);
    delay(1000);

    // This firmware intentionally does blocking work (servo timing + HTTP)
    // inside loop(). Don't let the watchdog reset the board while a feed or
    // network call is in progress.
    //
    // IMPORTANT (arduino-esp32 4.0 / ESP-IDF 5): do NOT esp_task_wdt_delete()
    // the loop task. arduino-esp32's loopTask itself calls
    // esp_task_wdt_reset() after every loop(); if the task is unsubscribed it
    // logs "task_wdt: esp_task_wdt_reset: task not found" forever. Instead,
    // reconfigure the task WDT with a very long timeout and don't panic, and
    // leave the loop task subscribed. Also disable the hardware TG0/TG1 WDTs.
    esp_task_wdt_config_t wdtCfg = {};
    wdtCfg.timeout_ms = 60000;   // generous timeout for blocking feed/HTTP
    wdtCfg.idle_core_mask = 0;   // don't watch idle tasks
    wdtCfg.trigger_panic = false;
    esp_task_wdt_reconfigure(&wdtCfg);
    disableCore0WDT();           // hardware TG0 watchdog
    disableCore1WDT();           // hardware TG1 watchdog

    Serial.println("--- SmartVet Feeder Booting ---");

    preferences.begin("feeder", false);
    lastFeedMinute = preferences.getInt("lastMin", -1);
    lastTriggerKey = preferences.getString("lastTrig", "");

    scale.begin(LOADCELL_DOUT_PIN, LOADCELL_SCK_PIN);
    scale.set_scale(calibration_factor);
    scale.tare(); // start with the empty feeder as 0.0 g

    // Leave the servo COMPLETELY UNTOUCHED at boot: no attach, no pulses.
    // On a continuous-rotation (360 deg) servo, any PWM pulse = movement;
    // sending nothing keeps it perfectly still. The servo is only attached
    // and driven inside feedPet() when a feed is actually triggered.
    // NOTE: a continuous servo has no "hold position"; it only stops while
    // receiving a stop pulse or no signal, so do nothing here at power-on.
    feederServo.setPeriodHertz(50);

    if (!rtc.begin()) {
        Serial.println("Couldn't find RTC! Check wiring.");
        while (1);
    }
    if (rtc.lostPower()) {
        rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
    }

    Serial.print("Connecting to WiFi: ");
    Serial.println(ssid);
    WiFi.mode(WIFI_STA);
    WiFi.begin(ssid, password);
    WiFi.setAutoReconnect(true);
    WiFi.persistent(true);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 30) {
        delay(500);
        Serial.print(".");
        attempts++;
    }
    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\nWiFi Connected!");
        // Sync the ESP32 system clock to UTC via NTP (does NOT touch the
        // DS3231 local-time rtc used for schedule matching).
        configTime(0, 0, "pool.ntp.org", "time.nist.gov", "time.google.com");
    } else {
        Serial.println("\nWiFi Failed to connect.");
    }

    Serial.println("--- System Ready ---");
    Serial.println("Type 'f' to feed manually.");
    Serial.println("Type 't' to TARE (reset weight to 0.0g).");
    Serial.print("Schedule source: ");
    Serial.println(scheduleUrl);
    Serial.print("Event sink:    ");
    Serial.println(serverUrl);
}

// ============== MAIN LOOP ==============

void loop() {
    DateTime now = rtc.now();

    // ---- Serial commands ----
    if (Serial.available() > 0) {
        char command = Serial.read();
        if (command == 'f' || command == 'F') {
            saveLastMinute(now.minute());
            feedPet(MANUAL_FEED_GRAMS, "manual", "");
        }
        if (command == 't' || command == 'T') {
            tareScale("serial command");
        }
    }

    // ---- Scheduled automatic feeding ----
    // Check BEFORE any blocking network call so a slow schedule poll can't
    // straddle the scheduled minute and skip the trigger.
    if (scheduleCount > 0 && schedulesLoaded) {
        DateTime nowLoop = rtc.now();
        int dow0 = nowLoop.dayOfTheWeek(); // RTClib: 0=Sunday..6=Saturday (matches daysOfWeek)
        int hour24 = nowLoop.hour();
        int minuteNow = nowLoop.minute();

        // 12-hour view of "now" for the matcher
        int currentHour12 = hour24 % 12;
        if (currentHour12 == 0) currentHour12 = 12;
        bool currentIsPM = (hour24 >= 12);

        for (int i = 0; i < scheduleCount; i++) {
            FeedingSchedule& s = schedules[i];
            if (!s.isActive) continue;

            int h12, m;
            bool pm;
            // Match against LOCAL wall-clock timeOfDay (the schedule's own
            // timezone + the RTC's local time), NOT the UTC-converted
            // feedTimeUtc field. The feeder clock is local, so comparing a
            // local RTC against a UTC time can never match.
            const String& hm = s.timeOfDay.length() ? s.timeOfDay : s.feedTimeUtc;
            setFeedTime(hm, h12, pm, m);

            if (h12 == currentHour12 && m == minuteNow && pm == currentIsPM) {
                if (((s.daysMask >> dow0) & 1) == 0) continue;

                // Fire at most once per minute per schedule (survives reboots).
                char keyBuf[40];
                sprintf(keyBuf, "%04d-%02d-%02d %02d:%02d",
                        nowLoop.year(), nowLoop.month(), nowLoop.day(),
                        hour24, minuteNow);
                String triggerKey = String(keyBuf) + " " + s.id;
                if (triggerKey == lastTriggerKey) continue;

                Serial.println("--- AUTOMATIC FEEDING TRIGGERED ---");
                Serial.print("Schedule: ");
                Serial.println(s.id);
                Serial.print("Pet: ");
                Serial.println(s.petName.length() ? s.petName : String("unknown"));
                Serial.print("Amount: ");
                Serial.print(s.amountGrams, 1);
                Serial.println(" g");

                lastTriggerKey = triggerKey;
                preferences.putString("lastTrig", lastTriggerKey);

                saveLastMinute(minuteNow);
                feedPet(s.amountGrams, "scheduled", s.id);
            }
        }
    }

    // ---- Pull the feeding plan from the veterinary system ----
    // AFTER the schedule check so a slow request can't eat the scheduled
    // minute. Fetch IMMEDIATELY on boot (lastSchedulePoll==0), then retry
    // quickly until schedules load, then poll every SCHEDULE_POLL_SEC.
    unsigned long schedPollMs =
        (schedulesLoaded ? SCHEDULE_POLL_SEC : SCHEDULE_RETRY_SEC) * 1000UL;
    if (lastSchedulePoll == 0 || millis() - lastSchedulePoll >= schedPollMs) {
        lastSchedulePoll = millis();
        fetchSchedules();
    }

    // ---- Live weight readout ----
    if (scale.is_ready()) {
        float weight = readWeightGrams(20);
        Serial.print("Time: ");
        Serial.print(now.hour());
        Serial.print(":");
        if (now.minute() < 10) Serial.print('0');
        Serial.print(now.minute());
        Serial.print(" | Weight: ");
        Serial.print(weight, 2);
        Serial.println(" g");
    }

    delay(500);
}

// ============== PERSISTENCE ==============

void saveLastMinute(int minute) {
    lastFeedMinute = minute;
    preferences.putInt("lastMin", minute);
}

// ============== SCALE ==============

float readWeightGrams(int samples) {
    if (!scale.is_ready()) return 0.0f;
    return scale.get_units(samples);
}

// Reset the load cell offset so the current weight reads 0.0 g.
void tareScale(const String& origin) {
    Serial.print("Taring scale (");
    Serial.print(origin);
    Serial.println(")...");
    delay(300);
    scale.tare();
    Serial.println("Scale is now 0.0g.");
    Serial.print("Weight now: ");
    Serial.print(readWeightGrams(20), 2);
    Serial.println(" g");
}

// ============== FETCH SCHEDULES FROM SMARTVET ==============

void fetchSchedules() {
    if (WiFi.status() != WL_CONNECTED) return;

    WiFiClientSecure client;
    client.setInsecure();
    client.setTimeout(SCHEDULE_HTTP_TIMEOUT_MS / 1000); // seconds (WiFiClient)

    HTTPClient http;
    http.begin(client, scheduleUrl);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);
    http.setTimeout(SCHEDULE_HTTP_TIMEOUT_MS);   // ms (HTTPClient read timeout)
    http.setConnectTimeout(SCHEDULE_HTTP_TIMEOUT_MS); // ms (TCP connect)

    int httpResponseCode = http.GET();

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        String payload = http.getString();

        // A veterinary user pressed "Tare scale" for this feeder.
        if (jsonGetBool(payload, "tareRequested", false)) {
            Serial.println("Tare requested by the veterinary system.");
            tareScale("veterinary system");
        }

        // Track the pet assigned to this device in SmartVet.
        String pet = jsonGetString(payload, "petId", "");
        if (pet.length() > 0) assignedPetId = pet;

        int parsed = parseSchedules(payload);
        if (parsed > 0) {
            schedulesLoaded = true;
        }
        Serial.print("Schedules loaded: ");
        Serial.println(scheduleCount);
    } else {
        Serial.print("Schedule fetch failed. Server response: ");
        Serial.println(httpResponseCode);
        // Do NOT clear already-loaded schedules on failure.
    }
    http.end();
}

// Parse the SmartVet schedules payload into `schedules`.
// Payload shape (GET /api/iot/feeding-schedules):
// { "schedules": [ { "id", "pet": {...}, "timeOfDay", "feedTimeUtc",
//    "daysOfWeek": [0..6], "amountGrams", "timezone", "isActive" }, ... ],
//   "tareRequested": bool, "petId": "..." }
int parseSchedules(const String& payload) {
    scheduleCount = 0;

    int arrKey = jsonFindTopLevelKey(payload, "schedules");
    if (arrKey < 0 || arrKey >= (int)payload.length() || payload[arrKey] != '[') return 0;

    int len = (int)payload.length();
    int i = arrKey + 1; // inside array

    while (i < len && scheduleCount < MAX_SCHEDULES) {
        i = jsonSkipWs(payload, i);
        if (i >= len || payload[i] == ']') break;
        if (payload[i] == ',') { i++; continue; }
        if (payload[i] != '{') { i++; continue; }

        int objEnd = jsonSkipValue(payload, i);
        String obj = payload.substring(i, objEnd);

        FeedingSchedule& s = schedules[scheduleCount];
        s.id          = jsonGetString(obj, "id");
        s.timeOfDay   = jsonGetString(obj, "timeOfDay");
        s.feedTimeUtc = jsonGetString(obj, "feedTimeUtc");
        if (s.feedTimeUtc.length() == 0) s.feedTimeUtc = s.timeOfDay;
        s.amountGrams = (float)jsonGetNumber(obj, "amountGrams", 0.0);
        s.timezone    = jsonGetString(obj, "timezone");
        s.isActive    = jsonGetBool(obj, "isActive", true);
        s.petName     = jsonGetString(jsonGetObject(obj, "pet"), "name");
        s.petId       = jsonGetString(jsonGetObject(obj, "pet"), "id");

        s.daysMask = 0;
        int days[8];
        int nDays = jsonGetIntArray(obj, "daysOfWeek", days, 8);
        for (int d = 0; d < nDays; d++) {
            int day = days[d];
            if (day >= 0 && day <= 6) s.daysMask |= (1 << day);
        }

        scheduleCount++;
        i = objEnd;
    }

    return scheduleCount;
}

String getCurrentScheduleId() {
    return currentScheduleId;
}

// ============== DISPENSING ==============

void feedPet(float targetGrams, const String& sourceType, const String& scheduleId) {
    Serial.println(">>> FEEDING STARTED <<<");
    currentScheduleId = scheduleId;
    currentTargetGrams = targetGrams;
    if (currentTargetGrams < 1.0f) currentTargetGrams = 1.0f;

    String startedAt = nowUtcString(rtc);

    // ---- Original dispensing choreography (preserved) ----

    // WAKE UP THE SERVO first so it opens as soon as the scheduled time hits.
    feederServo.attach(SERVO_PIN, 500, 2400);
    delay(50); // Tiny delay to let it initialize

    // Capture pre-feed weight BEFORE any food is dispensed, but with a
    // single sample so it doesn't delay opening the servo.
    float startWeight = readWeightGrams(1);

    feederServo.write(SPIN_RIGHT);
    delay(450);
    feederServo.write(STOP_ANGLE);

    delay(1000);

    feederServo.write(SPIN_LEFT);
    delay(1000);
    feederServo.write(STOP_ANGLE);

    delay(200);
    feederServo.write(SPIN_LEFT);
    delay(220);
    feederServo.write(STOP_ANGLE);

    delay(1500);

    // ---- Stop the servo and put it to sleep so it can't keep spinning ----
    // NOTE: this is a CONTINUOUS-ROTATION (360 deg) servo. write(STOP_ANGLE)
    // halts it; removing the PWM signal with detach() then holds it stopped.
    // Do NOT re-pulse the dispensing direction afterwards.
    feederServo.write(STOP_ANGLE);
    feederServo.detach();

    delay(500); // let any food settle on the load cell

    float endWeight = readWeightGrams(20);
    float dispensed = endWeight - startWeight;
    if (dispensed < 0.0f) dispensed = 0.0f;

    String completedAt = nowUtcString(rtc);

    Serial.print(">>> FEEDING FINISHED. Dispensed: ");
    Serial.print(dispensed, 2);
    Serial.println("g <<<");

    if (sending) return;
    sending = true;

    sendToServer(currentTargetGrams, dispensed, sourceType, getCurrentScheduleId(), startedAt, completedAt);

    sending = false;
    currentScheduleId = "";
}

// ============== REPORT EVENT TO SMARTVET ==============

void sendToServer(float requestedGrams, float dispensedGrams,
                  const String& sourceType, const String& scheduleId,
                  const String& startedAt, const String& completedAt) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("Wi-Fi Disconnected. Data not sent.");
        return;
    }

    // The veterinary system requires requestedGrams between 1 and 5000.
    float requested = requestedGrams;
    if (requested < 1.0f) requested = 1.0f;
    if (requested > 5000.0f) requested = 5000.0f;
    float dispensed = dispensedGrams;
    if (dispensed < 0.0f) dispensed = 0.0f;
    if (dispensed > 5000.0f) dispensed = 5000.0f;

    WiFiClientSecure client;
    client.setInsecure();

    HTTPClient http;
    http.begin(client, serverUrl);
    http.setTimeout(8000);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);

    String eventId = "EVT-" + String(millis()) + "-" + String(esp_random(), HEX);

    // Pet id: for scheduled feeds prefer the schedule's pet, else the pet
    // assigned to this device in SmartVet.
    String effectivePetId = assignedPetId;
    if (scheduleId.length() > 0) {
        for (int i = 0; i < scheduleCount; i++) {
            if (schedules[i].id == scheduleId && schedules[i].petId.length() > 0) {
                effectivePetId = schedules[i].petId;
                break;
            }
        }
    }

    String jsonPayload = "{\"eventId\":\"" + eventId + "\",";
    jsonPayload += "\"petId\":\"" + effectivePetId + "\",";
    jsonPayload += "\"deviceId\":\"" + String(deviceId) + "\",";
    if (scheduleId.length() > 0) {
        jsonPayload += "\"scheduleId\":\"" + scheduleId + "\",";
    }
    jsonPayload += "\"requestedGrams\":" + String(requested, 4) + ",";
    jsonPayload += "\"dispensedGrams\":" + String(dispensed, 2) + ",";
    jsonPayload += "\"status\":\"completed\",";
    jsonPayload += "\"source\":\"" + sourceType + "\",";
    jsonPayload += "\"startedAt\":\"" + startedAt + "\",";
    jsonPayload += "\"completedAt\":\"" + completedAt + "\"}";

    Serial.println("Sending to server: " + jsonPayload);

    int httpResponseCode = http.POST(jsonPayload);

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        Serial.print("Success! Server response: ");
        Serial.println(httpResponseCode);
    } else {
        Serial.print("Send failed. Server response: ");
        Serial.println(httpResponseCode);
        Serial.println(http.getString());
    }

    http.end();
}
  