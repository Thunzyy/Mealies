CREATE TABLE usage_limits (
  day TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('read','write')),
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day,operation)
);
