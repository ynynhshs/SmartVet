/*
 * SmartVet Automatic Feeder
 * ESP32 + HX711 load cell + servo + DS3231 RTC
 * ------------------------------------------------------------------
 * INTEGRATION (fill in BEFORE flashing):
 * 1. petId     : mongo _id of the approved pet (from SmartVet > Device Management)
 * 2. deviceId  : mongo _id of the registered feeder (same place)
 * 3. deviceToken: already filled in (do not change)
 * 4. serverUrl  : POST to https://smartvet-3yqh.onrender.com/api/clinic/feeding-events
 *    (the backend POST route must exist first - ask the developer to add it)
 * ------------------------------------------------------------------
 * CONTROLS
 *  'f' = manual feed now
 *  't' = tare (zero the scale with the empty bowl on it)
 * ------------------------------------------------------------------
 * LIBRARIES REQUIRED (Arduino IDE Library Manager):
 *  - WiFi, HTTPClient (ESP32 core)
 *  - ESP32Servo
 *  - RTClib (Adafruit) for DS3231
 *  - HX711 (DoktorT  / ESP32 HX711 library)
 */

#include "HX711.h"
#include <ESP32Servo.h>
#include <Wire.h>
#include <RTClib.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// ============== NETWORK ==============
const char* ssid = "iPhone 15 Pro Max";
const char* password = "123456789";

// REGISTERED DEVICE AUTH (from SmartVet device management -> the token you pasted)
const char* deviceToken = "f68a5ee660837205c82a1b70db4c1570d80b810151859efdaa1bbc7ef9441ac6";

// ============== FEEDING / SERVER ==============
// POST endpoint that records a dispense report on the backend.
// NOTE: this route must exist before the feeder can send data.
const char* serverUrl = "https://smartvet-3yqh.onrender.com/api/clinic/feeding-events";

// Device identity -> replaced with the real _id values from Device Management
const char* petId     = "REPLACE_WITH_REAL_PET_ID";     // e.g. "507f191e810c19729de860ea"
const char* deviceId  = "REPLACE_WITH_REAL_DEVICE_ID";  // e.g. "507f191e810c19729de860eb"

// ============== LOAD CELL ==============
const int LOADCELL_DOUT_PIN = 16;
const int LOADCELL_SCK_PIN  = 17;
const float calibration_factor = -524.76;  // your calibrated value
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

// ============== SCHEDULE (12-HOUR FORMAT, same as your calibrated plan) ==============
const int FEED_HOUR_1  = 11;
const int FEED_MIN_1   = 30;
const bool IS_PM_1     = true;

const int FEED_HOUR_2  = 5;
const int FEED_MIN_2   = 30;
const bool IS_PM_2     = true;

// ============== STATE ==============
bool sending = false;                 // guard against concurrent POSTs

// --- helper: format UTC timestamp "YYYY-MM-DDTHH:MM:SSZ" ---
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

    feederServo.setPeriodHertz(50);
    feederServo.attach(SERVO_PIN, 500, 2400);
    feederServo.write(STOP_ANGLE);

    if (!rtc.begin()) {
        Serial.println("Couldn't find RTC! Check wiring.");
        while (1);
    }
    if (rtc.lostPower()) {
        rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
    }

    Serial.print("Connecting to WiFi: ");
    Serial.println(ssid);
    WiFi.begin(ssid, password);
    WiFi.setAutoReconnect(true);
    WiFi.persistent(true);

    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
    }
    Serial.println("\nWiFi Connected!");

    Serial.println("--- System Ready ---");
    Serial.println("Type 'f' to feed manually.");
    Serial.println("Type 't' to TARE (zero the scale with the empty bowl on it).");
}

void loop() {
    DateTime now = rtc.now();

    // 12-hour schedule matching (same logic as your calibrated code)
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

    bool time1Match = (currentHour12 == FEED_HOUR_1 && now.minute() == FEED_MIN_1 && currentIsPM == IS_PM_1);
    bool time2Match = (currentHour12 == FEED_HOUR_2 && now.minute() == FEED_MIN_2 && currentIsPM == IS_PM_2);

    if ((time1Match || time2Match) && (now.minute() != lastFeedMinute)) {
        Serial.println("--- AUTOMATIC FEEDING TRIGGERED ---");
        saveLastMinute(now.minute());
        feedPet("scheduled");
    }

    // Optional: show current weight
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

// --- remember the minute we last fed (persisted across reboots) ---
void saveLastMinute(int minute) {
    lastFeedMinute = minute;
    preferences.putInt("lastMin", minute);
}

// --- open flap, dispense, close flap, report to server ---
void feedPet(String sourceType) {
    Serial.println(">>> FEEDING STARTED <<<");

    float startWeight = scale.get_units(20);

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

    float endWeight = scale.get_units(20);
    float dispensed = endWeight - startWeight;
    if (dispensed < 0) dispensed = 0;

    Serial.print(">>> FEEDING FINISHED. Dispensed: ");
    Serial.print(dispensed);
    Serial.println("g <<<");

    // Do not start another POST while one is already in flight.
    if (sending) {
        Serial.println("Previous delivery still in flight. Skipping this trigger.");
        return;
    }
    sending = true;

    sendToServer(dispensed, sourceType);

    // Reset the guard after the delivery attempt finishes (success or failure).
    sending = false;
}

// --- POST the dispense report to the server ---
void sendToServer(float weight, String sourceType) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("Wi-Fi Disconnected. Data not sent.");
        return;
    }

    WiFiClientSecure client;
    client.setInsecure();  // self-signed cert on Render free tier

    HTTPClient http;
    http.begin(client, serverUrl);
    http.setTimeout(65000);

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", deviceToken);

    // Build a unique eventId (random hex + boot counter) so retries never duplicate.
    static uint32_t bootCount = 0;
    String eventId = String(random(0xFFFFFFFF), HEX) + "-" + String(bootCount++);

    String jsonPayload = "{";
    jsonPayload += "\"eventId\":\"" + eventId + "\",";
    jsonPayload += "\"petId\":\"" + String(petId) + "\",";
    jsonPayload += "\"deviceId\":\"" + String(deviceId) + "\",";
    jsonPayload += "\"scheduleId\":null,";
    jsonPayload += "\"requestedGrams\":" + String(weight, 2) + ",";
    jsonPayload += "\"dispensedGrams\":" + String(weight, 2) + ",";
    jsonPayload += "\"status\":\"completed\",";
    jsonPayload += "\"source\":\"" + sourceType + "\",";
    jsonPayload += "\"startedAt\":\"" + nowUtcString(rtc) + "\",";
    jsonPayload += "\"completedAt\":\"" + nowUtcString(rtc) + "\"}";
    jsonPayload += "}";

    Serial.println("Sending to server: " + jsonPayload);

    int httpResponseCode = http.POST(jsonPayload);

    if (httpResponseCode >= 200 && httpResponseCode < 300) {
        Serial.print("Success! Server response: ");
        Serial.println(httpResponseCode);
        Serial.println("Server says: " + http.getString());
    } else {
        Serial.print("Send failed. Server response: ");
        Serial.println(httpResponseCode);
        Serial.print("Body: ");
        Serial.println(http.getString());
    }

    http.end();
}
