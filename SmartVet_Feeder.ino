#include "HX711.h"
#include <ESP32Servo.h>
#include <Wire.h>
#include <RTClib.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// --- Forward declarations ---
void setup();
void loop();
void saveLastMinute(int minute);
void feedPet(String sourceType);
void sendToServer(float weight, String sourceType);
void setFeedTime(const String& hm, int& hour12, bool& isPm, int& minute);
void fetchSchedules();
int parseSchedules(const String& payload);
String getCurrentScheduleId();
String nowUtcString(RTC_DS3231& rtc);

// ============== NETWORK ==============
const char* ssid = "SmartVet";
const char* password = "123456789";
const char* deviceToken = "f68a5ee660837205c82a1b70db4c1570d80b810151859efdaa1bbc7ef9441ac6";

// ============== SERVER ==============
const char* serverUrl = "https://smartvet-3yqh.onrender.com/api/clinic/feeding-events";
const char* scheduleUrl = "https://smartvet-3yqh.onrender.com/api/clinic/feeding-schedules";
const char* petId     = "6af8af1b94390fc62b21c969";  
const char* deviceId  = "6b0dae515f43a4c2b72c450b";  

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

// ============== SCHEDULE ==============
#define SCHEDULE_POLL_SEC 30
#define HTTP_TIMEOUT_SEC 65
#define MAX_SCHEDULES 8
int scheduleCount = 0;
bool schedulesLoaded = false;
struct FeedingSchedule {
    String id;
    String timeOfDay;
    String feedTimeUtc;
    int daysMask;
    float amountGrams;
    String timezone;
    bool isActive;
    String petName;
};
FeedingSchedule schedules[MAX_SCHEDULES];

bool sending = false;
unsigned long lastSchedulePoll = 0;

String nowUtcString(RTC_DS3231& rtc) {
    DateTime now = rtc.now();
    char buf[25];
    sprintf(buf, "%04d-%02d-%02dT%02d:%02d:%02dZ",
            now.year(), now.month(), now.day(),
            now.hour(), now.minute(), now.second());
    return String(buf);
}

void setup() {
    delay(1000);
    Serial.begin(115200);
    delay(1000);

    Serial.println("--- SmartVet Feeder Booting ---");

    preferences.begin("feeder", false);
    lastFeedMinute = preferences.getInt("lastMin", -1);

    scale.begin(LOADCELL_DOUT_PIN, LOADCELL_SCK_PIN);
    scale.set_scale(calibration_factor);
    scale.tare();

    // Attach servo for boot, but DETACH it right after so it stays still during WiFi
    feederServo.setPeriodHertz(50);
    feederServo.attach(SERVO_PIN, 500, 2400);
    feederServo.write(STOP_ANGLE);
    delay(500);
    feederServo.detach(); // <--- THIS STOPS THE GLITCH DURING WIFI CONNECT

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
    } else {
        Serial.println("\nWiFi Failed to connect.");
    }

    Serial.println("--- System Ready ---");
    Serial.println("Type 'f' to feed manually.");
    Serial.println("Type 't' to TARE.");
}

void loop() {
    DateTime now = rtc.now();
    int currentHour12 = now.hour() % 12;
    if (currentHour12 == 0) currentHour12 = 12;
    bool currentIsPM = (now.hour() >= 12);

    if (Serial.available() > 0) {
        char command = Serial.read();
        if (command == 'f' || command == 'F') {
            saveLastMinute(now.minute());
            feedPet("manual");
        }
        if (command == 't' || command == 'T') {
            Serial.println("Taring scale...");
            delay(500);
            scale.tare();
            Serial.println("Scale is now 0.0g.");
        }
    }

    if (millis() - lastSchedulePoll >= (SCHEDULE_POLL_SEC * 1000UL)) {
        lastSchedulePoll = millis();
        fetchSchedules();
    }

    if (scheduleCount > 0 && schedulesLoaded) {
        DateTime nowLoop = rtc.now();
        int dow0 = nowLoop.dayOfTheWeek() - 1;

        for (int i = 0; i < scheduleCount; i++) {
            FeedingSchedule& s = schedules[i];
            if (!s.isActive) continue;

            int h12, m;
            bool pm;
            setFeedTime(s.feedTimeUtc, h12, pm, m);
            if (h12 == currentHour12 && m == nowLoop.minute() && pm == currentIsPM) {
                if ((s.daysMask >> dow0) & 1) {
                    Serial.println("--- AUTOMATIC FEEDING TRIGGERED ---");
                    saveLastMinute(nowLoop.minute());
                    feedPet("scheduled");
                }
            }
        }
    }

    if (scale.is_ready()) {
        float weight = scale.get_units(20);
        Serial.print("Time: ");
        Serial.print(currentHour12);
        Serial.print(":");
        if (now.minute() < 10) Serial.print('0');
        Serial.print(now.minute());
        Serial.print(" ");
        Serial.print(currentIsPM ? "PM" : "AM");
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

void fetchSchedules() {
    if (WiFi.status() != WL_CONNECTED) return;

    WiFiClientSecure client;
    client.setInsecure();

    HTTPClient http;
    http.begin(client, scheduleUrl);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);
    http.setTimeout(HTTP_TIMEOUT_SEC * 1000);

    int httpResponseCode = http.GET();

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        String payload = http.getString();
        int parsed = parseSchedules(payload);
        if (parsed > 0) {
            schedulesLoaded = true;
        }
    }
    http.end();
}

int parseSchedules(const String& payload) {
    return 0; // Placeholder
}

String getCurrentScheduleId() {
    return ""; // Placeholder
}

void feedPet(String sourceType) {
    Serial.println(">>> FEEDING STARTED <<<");
    float startWeight = scale.get_units(20);

    // WAKE UP THE SERVO
    feederServo.attach(SERVO_PIN, 500, 2400); 
    delay(50); // Tiny delay to let it initialize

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

    // PUT THE SERVO TO SLEEP SO IT DOESN'T GLITCH AGAIN
    feederServo.detach(); 

    float endWeight = scale.get_units(20);
    float dispensed = endWeight - startWeight;
    if (dispensed < 0) dispensed = 0;

    Serial.print(">>> FEEDING FINISHED. Dispensed: ");
    Serial.print(dispensed);
    Serial.println("g <<<");

    if (sending) return;
    sending = true;

    sendToServer(dispensed, sourceType);
    sending = false;
}

void setFeedTime(const String& hm, int& hour12, bool& isPm, int& minute) {
    int h = hm.toInt();
    minute = h % 100;
    h /= 100;
    hour12 = h % 12;
    if (hour12 == 0) hour12 = 12;
    isPm = (h >= 12);
}

void sendToServer(float weight, String sourceType) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("Wi-Fi Disconnected. Data not sent.");
        return;
    }

    WiFiClientSecure client;
    client.setInsecure(); 

    HTTPClient http;
    http.begin(client, serverUrl);
    http.setTimeout(65000);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);

    String jsonPayload = "{\"eventId\":\"EVT-" + String(millis()) + "\",";
    jsonPayload += "\"petId\":\"" + String(petId) + "\",";
    jsonPayload += "\"deviceId\":\"" + String(deviceId) + "\",";
    jsonPayload += "\"requestedGrams\":" + String(weight, 2) + ",";
    jsonPayload += "\"dispensedGrams\":" + String(weight, 2) + ",";
    jsonPayload += "\"status\":\"completed\",";
    jsonPayload += "\"source\":\"" + sourceType + "\",";
    
    DateTime now = rtc.now();
    char timeStr[25];
    sprintf(timeStr, "%04d-%02d-%02dT%02d:%02d:%02dZ", now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());
    jsonPayload += "\"startedAt\":\"" + String(timeStr) + "\",";
    jsonPayload += "\"completedAt\":\"" + String(timeStr) + "\"}";

    Serial.println("Sending to server: " + jsonPayload);

    int httpResponseCode = http.POST(jsonPayload);

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        Serial.print("Success! Server response: ");
        Serial.println(httpResponseCode);
    } else {
        Serial.print("Send failed. Server response: ");
        Serial.println(httpResponseCode);
    }

    http.end();
}