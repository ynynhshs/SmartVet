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
const char* ssid = "AMADAR";
const char* password = "Agrivet01";
const char* deviceToken = "f68a5ee660837205c82a1b70db4c1570d80b810151859efdaa1bbc7ef9441ac6";

// ============== SERVER ==============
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
const int SPIN_RIGHT = 180; // Open
const int SPIN_LEFT  = 65;  // Close (Medium-gentle)
const unsigned long OPEN_MS  = 600;  
const unsigned long CLOSE_MS = 1100; // Main close
const unsigned long TAP_MS   = 180;  // Gentle tap
Servo feederServo;

// ============== RTC ==============
RTC_DS3231 rtc;

// ============== MEMORY ==============
Preferences preferences;
int lastFeedMinute = -1;

// ============== DISPENSING ==============
const float MANUAL_FEED_GRAMS      = 50.0f; 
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
    int daysMask;
    float amountGrams;
    String timezone;
    bool isActive;
    String petName;
};
FeedingSchedule schedules[MAX_SCHEDULES];

String currentScheduleId = "";
String assignedPetId = String(petId);
String lastTriggerKey = "";

bool sending = false;
unsigned long lastSchedulePoll = 0;

// ============== SMALL SELF-CONTAINED JSON READER ==============
int jsonSkipWs(const String& s, int i) {
    int len = (int)s.length();
    while (i < len && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++;
    return i;
}
int jsonSkipString(const String& s, int i) {
    int len = (int)s.length();
    i++;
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
int jsonFindTopLevelKey(const String& obj, const String& key) {
    int len = (int)obj.length();
    int i = jsonSkipWs(obj, 0);
    if (i >= len || obj[i] != '{') return -1;
    i++;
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
        i = jsonSkipWs(obj, i + 1);

        if (k == key) return i;
        i = jsonSkipValue(obj, i);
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
            if (e == 'u' && i + 5 < len) { out += '?'; i += 5; continue; }
        }
        out += c;
    }
    return out;
}
String jsonGetString(const String& obj, const String& key, const String& def = "") {
    int i = jsonFindTopLevelKey(obj, key);
    if (i < 0 || i >= (int)obj.length() || obj[i] != '"') return def;
    int end = jsonSkipString(obj, i) - 1;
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
    i++;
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
    time_t t = time(nullptr);
    if (t >= 1700000000) {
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

    esp_task_wdt_config_t wdtCfg = {};
    wdtCfg.timeout_ms = 60000;
    wdtCfg.idle_core_mask = 0;
    wdtCfg.trigger_panic = false;
    esp_task_wdt_reconfigure(&wdtCfg);
    disableCore0WDT();
    disableCore1WDT();

    Serial.println("--- SmartVet Feeder Booting ---");

    preferences.begin("feeder", false);
    lastFeedMinute = preferences.getInt("lastMin", -1);
    lastTriggerKey = preferences.getString("lastTrig", "");

    scale.begin(LOADCELL_DOUT_PIN, LOADCELL_SCK_PIN);
    scale.set_scale(calibration_factor);
    scale.tare();

    // Leave servo completely untouched on boot. No attach.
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
        configTime(0, 0, "pool.ntp.org", "time.nist.gov", "time.google.com");
    } else {
        Serial.println("\nWiFi Failed to connect.");
    }

    Serial.println("--- System Ready ---");
    Serial.println("Type 'f' to feed manually.");
    Serial.println("Type 't' to TARE (reset weight to 0.0g).");
}

// ============== MAIN LOOP ==============
void loop() {
    DateTime now = rtc.now();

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

    if (scheduleCount > 0 && schedulesLoaded) {
        DateTime nowLoop = rtc.now();
        int dow0 = nowLoop.dayOfTheWeek(); 
        int hour24 = nowLoop.hour();
        int minuteNow = nowLoop.minute();

        int currentHour12 = hour24 % 12;
        if (currentHour12 == 0) currentHour12 = 12;
        bool currentIsPM = (hour24 >= 12);

        for (int i = 0; i < scheduleCount; i++) {
            FeedingSchedule& s = schedules[i];
            if (!s.isActive) continue;

            int h12, m;
            bool pm;
            const String& hm = s.timeOfDay.length() ? s.timeOfDay : s.feedTimeUtc;
            setFeedTime(hm, h12, pm, m);

            if (h12 == currentHour12 && m == minuteNow && pm == currentIsPM) {
                if (((s.daysMask >> dow0) & 1) == 0) continue;

                char keyBuf[40];
                sprintf(keyBuf, "%04d-%02d-%02d %02d:%02d",
                        nowLoop.year(), nowLoop.month(), nowLoop.day(),
                        hour24, minuteNow);
                String triggerKey = String(keyBuf) + " " + s.id;
                if (triggerKey == lastTriggerKey) continue;

                Serial.println("--- AUTOMATIC FEEDING TRIGGERED ---");
                lastTriggerKey = triggerKey;
                preferences.putString("lastTrig", lastTriggerKey);

                saveLastMinute(minuteNow);
                feedPet(s.amountGrams, "scheduled", s.id);
            }
        }
    }

    unsigned long schedPollMs = (schedulesLoaded ? SCHEDULE_POLL_SEC : SCHEDULE_RETRY_SEC) * 1000UL;
    if (lastSchedulePoll == 0 || millis() - lastSchedulePoll >= schedPollMs) {
        lastSchedulePoll = millis();
        fetchSchedules();
    }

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

void saveLastMinute(int minute) {
    lastFeedMinute = minute;
    preferences.putInt("lastMin", minute);
}

float readWeightGrams(int samples) {
    if (!scale.is_ready()) return 0.0f;
    return scale.get_units(samples);
}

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

void fetchSchedules() {
    if (WiFi.status() != WL_CONNECTED) return;

    WiFiClientSecure client;
    client.setInsecure();
    client.setTimeout(SCHEDULE_HTTP_TIMEOUT_MS / 1000);

    HTTPClient http;
    http.begin(client, scheduleUrl);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);
    http.setTimeout(SCHEDULE_HTTP_TIMEOUT_MS);
    http.setConnectTimeout(SCHEDULE_HTTP_TIMEOUT_MS);

    int httpResponseCode = http.GET();

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        String payload = http.getString();

        if (jsonGetBool(payload, "tareRequested", false)) {
            Serial.println("Tare requested by the veterinary system.");
            tareScale("veterinary system");
        }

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
    }
    http.end();
}

int parseSchedules(const String& payload) {
    scheduleCount = 0;
    int arrKey = jsonFindTopLevelKey(payload, "schedules");
    if (arrKey < 0 || arrKey >= (int)payload.length() || payload[arrKey] != '[') return 0;

    int len = (int)payload.length();
    int i = arrKey + 1;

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

    // WAKE UP THE SERVO
    feederServo.attach(SERVO_PIN, 500, 2400);
    delay(50); 

    float startWeight = readWeightGrams(1);

    // 1. Open
    feederServo.write(SPIN_RIGHT);
    delay(OPEN_MS); 
    feederServo.write(STOP_ANGLE); 
    delay(1000); 

    // 2. Main Close
    feederServo.write(SPIN_LEFT);
    delay(CLOSE_MS);
    feederServo.write(STOP_ANGLE); 
    
    // 3. The Tap-Tap
    delay(200); 
    feederServo.write(SPIN_LEFT);
    delay(TAP_MS);
    feederServo.write(STOP_ANGLE); 

    // ----- CRITICAL FIX: DETACH IMMEDIATELY -----
    feederServo.detach(); 

    delay(500); 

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