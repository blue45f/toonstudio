export type RedisArgument = string | number;
export type RedisCommand = readonly RedisArgument[];

export const ACQUIRE_LEASE_SCRIPT = `
local acquired = redis.call("SET", KEYS[1], ARGV[1], "NX", "PX", ARGV[2])
if acquired then
  return {1, tonumber(ARGV[2])}
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  return redis.error_reply("COORDINATION_LEASE_TTL_INVALID")
end
return {0, ttl}
`.trim();

export const RENEW_LEASE_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if not current then
  return {0, -1}
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  return redis.error_reply("COORDINATION_LEASE_TTL_INVALID")
end
if current ~= ARGV[1] then
  return {0, ttl}
end
redis.call("PEXPIRE", KEYS[1], ARGV[2])
return {1, tonumber(ARGV[2])}
`.trim();

export const RELEASE_LEASE_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if not current then
  return {0, -1}
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  return redis.error_reply("COORDINATION_LEASE_TTL_INVALID")
end
if current ~= ARGV[1] then
  return {0, ttl}
end
redis.call("DEL", KEYS[1])
return {1, -1}
`.trim();

export const RESERVE_RECEIPT_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if not current then
  redis.call("SET", KEYS[1], "p:" .. ARGV[1] .. ":" .. ARGV[2], "PX", ARGV[3])
  return {1, 1, tonumber(ARGV[3])}
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  return redis.error_reply("COORDINATION_RECEIPT_TTL_INVALID")
end
if string.len(current) ~= 131 then
  return redis.error_reply("COORDINATION_RECEIPT_VALUE_INVALID")
end
local requestFingerprint = string.sub(current, -64)
if requestFingerprint ~= ARGV[2] then
  return {0, 3, ttl}
end
local prefix = string.sub(current, 1, 2)
if prefix == "p:" then
  return {0, 1, ttl}
end
if prefix == "c:" then
  return {0, 2, ttl}
end
return redis.error_reply("COORDINATION_RECEIPT_VALUE_INVALID")
`.trim();

export const COMPLETE_RECEIPT_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if not current then
  return 0
end
if string.len(current) ~= 131 then
  return redis.error_reply("COORDINATION_RECEIPT_VALUE_INVALID")
end
local requestFingerprint = string.sub(current, -64)
if requestFingerprint ~= ARGV[3] then
  return -2
end
local pending = "p:" .. ARGV[1] .. ":" .. ARGV[3]
local completed = "c:" .. ARGV[2] .. ":" .. ARGV[3]
if current == pending then
  redis.call("SET", KEYS[1], completed, "XX", "PX", ARGV[4])
  return 1
end
if current == completed then
  return 2
end
return -1
`.trim();

export const RECORD_CIRCUIT_FAILURE_SCRIPT = `
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local failures = redis.call("HINCRBY", KEYS[1], "failures", 1)
local openedUntil = tonumber(redis.call("HGET", KEYS[1], "openedUntil") or "0")
if failures >= tonumber(ARGV[1]) then
  local candidate = now + tonumber(ARGV[2])
  if candidate > openedUntil then
    openedUntil = candidate
    redis.call("HSET", KEYS[1], "openedUntil", tostring(openedUntil))
  end
end
redis.call("PEXPIRE", KEYS[1], ARGV[3])
return {failures, openedUntil, now}
`.trim();

export const CLOSE_CIRCUIT_SCRIPT = `
redis.call("DEL", KEYS[1])
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
return {0, 0, now}
`.trim();

export const READ_CIRCUIT_SCRIPT = `
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local failures = tonumber(redis.call("HGET", KEYS[1], "failures") or "0")
local openedUntil = tonumber(redis.call("HGET", KEYS[1], "openedUntil") or "0")
if openedUntil > 0 and openedUntil <= now then
  redis.call("DEL", KEYS[1])
  return {0, 0, now}
end
return {failures, openedUntil, now}
`.trim();

/*
 * Redis Cluster requires every script key to be declared before EVAL, while the UTC window is not
 * known until Redis TIME executes. One stable HMAC provider key therefore contains exactly one
 * logical UTC-day window; the script resets that hash atomically when the server day changes.
 * This is the cluster-safe equivalent of selecting a Redis-time-derived daily key.
 */
export const CONSUME_BUDGET_SCRIPT = `
local clock = redis.call("TIME")
local nowSeconds = tonumber(clock[1])
local nowMilliseconds = nowSeconds * 1000 + math.floor(tonumber(clock[2]) / 1000)
local utcDay = math.floor(nowSeconds / 86400)
local windowId = tostring(utcDay)
local nextUtcDayMilliseconds = (utcDay + 1) * 86400000
local remainingTtlMs = nextUtcDayMilliseconds - nowMilliseconds + tonumber(ARGV[6])
if remainingTtlMs < 1000 then
  return redis.error_reply("COORDINATION_BUDGET_TTL_INVALID")
end

local currentWindow = redis.call("HGET", KEYS[1], "window")
if currentWindow and not string.match(currentWindow, "^%d+$") then
  return redis.error_reply("COORDINATION_BUDGET_WINDOW_INVALID")
end
if currentWindow and tonumber(currentWindow) > utcDay then
  return redis.error_reply("COORDINATION_BUDGET_WINDOW_INVALID")
end
if currentWindow and currentWindow ~= windowId then
  redis.call("DEL", KEYS[1])
  currentWindow = false
end
if not currentWindow then
  if redis.call("EXISTS", KEYS[1]) == 1 then
    return redis.error_reply("COORDINATION_BUDGET_STATE_INVALID")
  end
  redis.call("HSET", KEYS[1], "window", windowId, "requests", "0", "costs", "0")
end

local requestsValue = redis.call("HGET", KEYS[1], "requests")
local costsValue = redis.call("HGET", KEYS[1], "costs")
if not requestsValue or not costsValue or not string.match(requestsValue, "^%d+$") or not string.match(costsValue, "^%d+$") then
  return redis.error_reply("COORDINATION_BUDGET_STATE_INVALID")
end

local operationField = "operation:" .. ARGV[1]
local prior = redis.call("HGET", KEYS[1], operationField)
if prior then
  local accepted, requests, costs = string.match(prior, "^(%d):(%d+):(%d+)$")
  if not accepted or (accepted ~= "0" and accepted ~= "1") then
    return redis.error_reply("COORDINATION_BUDGET_RECEIPT_INVALID")
  end
  redis.call("PEXPIRE", KEYS[1], remainingTtlMs)
  return {2, tonumber(accepted), tonumber(requests), tonumber(costs), utcDay, remainingTtlMs}
end

local requests = tonumber(requestsValue)
local costs = tonumber(costsValue)
local nextRequests = requests + tonumber(ARGV[2])
local nextCosts = costs + tonumber(ARGV[3])
local accepted = 0
if nextRequests <= tonumber(ARGV[4]) and nextCosts <= tonumber(ARGV[5]) then
  accepted = 1
  requests = nextRequests
  costs = nextCosts
  redis.call("HSET", KEYS[1], "requests", tostring(requests), "costs", tostring(costs))
end
redis.call("HSET", KEYS[1], operationField, tostring(accepted) .. ":" .. tostring(requests) .. ":" .. tostring(costs))
redis.call("PEXPIRE", KEYS[1], remainingTtlMs)
return {1, accepted, requests, costs, utcDay, remainingTtlMs}
`.trim();

/*
 * Fixed-window auth limiter. Rejected attempts do not increment the counter, so a hostile caller
 * cannot turn one bounded key into an unbounded receipt/hash. The key itself is HMAC-derived by
 * `singleKey`, and the input contract permits only a SHA-256 subject fingerprint.
 */
export const CONSUME_RATE_LIMIT_SCRIPT = `
local currentRaw = redis.call("GET", KEYS[1])
if not currentRaw then
  redis.call("SET", KEYS[1], "1", "PX", ARGV[2])
  return {1, 1, tonumber(ARGV[2])}
end
if not string.match(currentRaw, "^%d+$") then
  return redis.error_reply("COORDINATION_RATE_LIMIT_VALUE_INVALID")
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl <= 0 then
  return redis.error_reply("COORDINATION_RATE_LIMIT_TTL_INVALID")
end
local current = tonumber(currentRaw)
if current >= tonumber(ARGV[1]) then
  return {0, current, ttl}
end
current = redis.call("INCR", KEYS[1])
return {1, current, ttl}
`.trim();
