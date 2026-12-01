//! Five-field cron (minute hour day-of-month month weekday, UTC) and the schedule rules of the system tasks.
use chrono::{DateTime, Datelike, Duration, TimeZone, Timelike, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

/// A schedule of a task: `{ "type": "interval", "value": 3600 }` (seconds), `{ "type": "cron", "value": "0 3 * * *" }`, `{ "type": "delay", "value": 60 }` (once, after seconds).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum Schedule {
    Interval(i64),
    Cron(String),
    Delay(i64),
}

const RANGES: [(u32, u32); 5] = [(0, 59), (0, 23), (1, 31), (1, 12), (0, 6)];
const NAMES: [&str; 5] = ["minute", "hour", "day of the month", "month", "weekday"];

fn parse_field(text: &str, (lo, hi): (u32, u32), what: &str) -> Result<BTreeSet<u32>, String> {
    let mut out = BTreeSet::new();
    for part in text.split(',') {
        let bad = || format!("bad cron expression: invalid {what} `{part}`");
        let (range, step) = match part.split_once('/') {
            Some((r, s)) => (r, Some(s.parse::<u32>().map_err(|_| bad())?)),
            None => (part, None),
        };
        let (mut a, mut b) = (lo, hi);
        if range != "*" {
            let (x, y) = match range.split_once('-') {
                Some((x, y)) => (x, Some(y)),
                None => (range, None),
            };
            a = x.parse::<u32>().map_err(|_| bad())?;
            b = match y {
                Some(y) => y.parse::<u32>().map_err(|_| bad())?,
                None if step.is_some() => hi,
                None => a,
            };
        }
        let step = step.unwrap_or(1);
        if step < 1 || a < lo || b > hi || a > b {
            return Err(format!("bad cron expression: {what} out of range `{part}`"));
        }
        let mut v = a;
        while v <= b {
            out.insert(v);
            v += step;
        }
    }
    Ok(out)
}

/// The next minute after `from` that the expression names (UTC); like cron, when both the day of the month and the weekday are restricted, either fits.
pub fn cron_next(expr: &str, from: DateTime<Utc>) -> Result<DateTime<Utc>, String> {
    let fields: Vec<&str> = expr.split_whitespace().collect();
    if fields.len() != 5 {
        return Err("bad cron expression: expected 5 fields (minute hour day month weekday)".into());
    }
    let mut sets = Vec::new();
    for i in 0..5 {
        sets.push(parse_field(fields[i], RANGES[i], NAMES[i])?);
    }
    let (dom_any, dow_any) = (fields[2] == "*", fields[4] == "*");
    let start = from.timestamp() / 60 * 60 + 60;
    let mut t = Utc.timestamp_opt(start, 0).single().ok_or("bad time")?;
    for _ in 0..(366 * 24 * 60) {
        if sets[0].contains(&t.minute()) && sets[1].contains(&t.hour()) && sets[3].contains(&t.month()) {
            let dom = sets[2].contains(&t.day());
            let dow = sets[4].contains(&t.weekday().num_days_from_sunday());
            if if dom_any || dow_any { dom && dow } else { dom || dow } {
                return Ok(t);
            }
        }
        t += Duration::minutes(1);
    }
    Err("cron has no next run: nothing in a year".into())
}

pub fn validate_schedule(s: &Option<Schedule>) -> Result<(), String> {
    match s {
        Some(Schedule::Interval(v)) if *v < 1 => Err("interval must be at least 1 second".into()),
        Some(Schedule::Delay(v)) if *v < 0 => Err("delay must be 0 or more seconds".into()),
        Some(Schedule::Cron(e)) => cron_next(e, Utc::now()).map(|_| ()),
        _ => Ok(()),
    }
}

/// When a task created or re-scheduled first runs: a task with no schedule or an interval runs at once, a delay after its seconds, a cron at its next minute.
pub fn first_run(s: &Option<Schedule>, from: DateTime<Utc>) -> Result<DateTime<Utc>, String> {
    Ok(match s {
        None | Some(Schedule::Interval(_)) => from,
        Some(Schedule::Delay(v)) => from + Duration::seconds(*v),
        Some(Schedule::Cron(e)) => cron_next(e, from)?,
    })
}

/// When a task runs again after a run (`None`: never, it was a manual or one-shot task).
pub fn next_after_run(s: &Option<Schedule>, started: DateTime<Utc>, finished: DateTime<Utc>) -> Option<DateTime<Utc>> {
    match s {
        Some(Schedule::Interval(v)) => Some((started + Duration::seconds(*v)).max(finished)),
        Some(Schedule::Cron(e)) => cron_next(e, finished).ok(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cron_finds_the_next_minute() {
        let from = Utc.with_ymd_and_hms(2026, 11, 20, 10, 7, 30).unwrap();
        assert_eq!(cron_next("*/15 * * * *", from).unwrap(), Utc.with_ymd_and_hms(2026, 11, 20, 10, 15, 0).unwrap());
        assert_eq!(cron_next("0 3 * * *", from).unwrap(), Utc.with_ymd_and_hms(2026, 11, 21, 3, 0, 0).unwrap());
        assert!(cron_next("61 * * * *", from).is_err());
        assert!(cron_next("* * * *", from).is_err());
    }

    #[test]
    fn the_schedule_json_is_the_one_of_the_api() {
        let s: Schedule = serde_json::from_str(r#"{"type":"interval","value":3600}"#).unwrap();
        assert_eq!(s, Schedule::Interval(3600));
        assert_eq!(serde_json::to_string(&Schedule::Cron("0 3 * * *".into())).unwrap(), r#"{"type":"cron","value":"0 3 * * *"}"#);
    }
}
