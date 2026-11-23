// Sample court scoreboard client for the tournament site (ESP32, Arduino framework).
//
// Sends the board's state to POST /api/scoreboard whenever it changes, plus a heartbeat every
// 30 s so the site knows the board is alive. Replace readBoard() with however your scoreboard
// controller exposes its numbers (buttons, serial from the board, etc.).
//
// Set WIFI_SSID / WIFI_PASS / SITE_URL / COURT_KEY below. The court key comes from
// Admin → Boards → "Create key" for that court.

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>

static const char *WIFI_SSID = "your-wifi";
static const char *WIFI_PASS = "your-password";
static const char *SITE_URL = "https://your-app.vercel.app/api/scoreboard";
static const char *COURT_KEY = "paste-the-court-key-here";

static const uint32_t HEARTBEAT_MS = 30000;
static const uint8_t MAX_SETS = 5;

struct SetScore {
  uint8_t left;
  uint8_t right;
};

struct Board {
  uint8_t left = 0;
  uint8_t right = 0;
  uint8_t set = 1;                 // current set number (1-based)
  SetScore done[MAX_SETS];         // finished sets
  uint8_t doneCount = 0;
};

static Board current;
static Board lastSent;
static uint32_t lastSendMs = 0;

// --- Replace this with your scoreboard's real input. -------------------------------------
// Demo: two buttons add a point to the left/right side; a third ends the set.
static const int PIN_LEFT = 25;
static const int PIN_RIGHT = 26;
static const int PIN_END_SET = 27;

static bool pressed(int pin) {
  static uint32_t lastMs[40] = {0};
  if (digitalRead(pin) == LOW && millis() - lastMs[pin] > 250) {
    lastMs[pin] = millis();
    return true;
  }
  return false;
}

static void readBoard(Board &b) {
  if (pressed(PIN_LEFT)) b.left++;
  if (pressed(PIN_RIGHT)) b.right++;
  if (pressed(PIN_END_SET) && b.doneCount < MAX_SETS) {
    b.done[b.doneCount++] = {b.left, b.right};
    b.left = 0;
    b.right = 0;
    b.set++;
  }
}
// -------------------------------------------------------------------------------------------

static bool sameBoard(const Board &a, const Board &b) {
  if (a.left != b.left || a.right != b.right || a.set != b.set || a.doneCount != b.doneCount) return false;
  for (uint8_t i = 0; i < a.doneCount; i++) {
    if (a.done[i].left != b.done[i].left || a.done[i].right != b.done[i].right) return false;
  }
  return true;
}

static bool sendBoard(const Board &b) {
  if (WiFi.status() != WL_CONNECTED) return false;

  JsonDocument doc;
  doc["left"] = b.left;
  doc["right"] = b.right;
  doc["set"] = b.set;
  JsonArray sets = doc["sets"].to<JsonArray>();
  for (uint8_t i = 0; i < b.doneCount; i++) {
    JsonObject s = sets.add<JsonObject>();
    s["left"] = b.done[i].left;
    s["right"] = b.done[i].right;
  }
  String body;
  serializeJson(doc, body);

  WiFiClientSecure tls;
  tls.setInsecure();  // Simplest setup. For production, pin the site's root certificate instead.
  HTTPClient http;
  http.begin(tls, SITE_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + COURT_KEY);
  int code = http.POST(body);
  http.end();
  Serial.printf("POST %s -> %d\n", body.c_str(), code);
  return code == 204;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LEFT, INPUT_PULLUP);
  pinMode(PIN_RIGHT, INPUT_PULLUP);
  pinMode(PIN_END_SET, INPUT_PULLUP);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\nConnected, IP %s\n", WiFi.localIP().toString().c_str());
}

void loop() {
  readBoard(current);
  bool changed = !sameBoard(current, lastSent);
  if (changed || millis() - lastSendMs > HEARTBEAT_MS) {
    if (sendBoard(current)) lastSent = current;
    lastSendMs = millis();  // also throttles retries when offline
  }
  if (WiFi.status() != WL_CONNECTED) WiFi.reconnect();
  delay(20);
}
