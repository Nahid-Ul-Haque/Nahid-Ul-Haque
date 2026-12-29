import fs from "node:fs";
import path from "node:path";

const username = process.env.GH_USERNAME || "Nahid-Ul-Haque";
const token = process.env.GH_TOKEN;

if (!token) {
  throw new Error("Missing GH_TOKEN environment variable.");
}

const query = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`;

async function fetchCalendar(from, to) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables: { login: username, from, to } }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL error (${res.status}): ${text}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GraphQL query errors: ${JSON.stringify(json.errors)}`);
  }

  return json.data.user.contributionsCollection.contributionCalendar;
}

function calculateStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));

  let longestStreak = 0;
  let runningStreak = 0;

  for (const day of sorted) {
    if (day.contributionCount > 0) {
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }
  }

  // আজ বা গতকাল থেকে শুরু হওয়া current streak হিসাব
  const todayUtc = new Date().toISOString().slice(0, 10);
  const dayMap = new Map(sorted.map((d) => [d.date, d.contributionCount]));

  let cursor = new Date(`${todayUtc}T00:00:00Z`);
  if ((dayMap.get(todayUtc) || 0) === 0) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  let currentStreak = 0;
  while (true) {
    const key = cursor.toISOString().slice(0, 10);
    if ((dayMap.get(key) || 0) > 0) {
      currentStreak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else {
      break;
    }
  }

  return { currentStreak, longestStreak };
}

async function main() {
  const now = new Date();
  const oneYearAgo = new Date(now);
  oneYearAgo.setUTCFullYear(now.getUTCFullYear() - 1);

  const calendar = await fetchCalendar(
    oneYearAgo.toISOString(),
    now.toISOString()
  );

  const days = calendar.weeks.flatMap((w) => w.contributionDays);
  const { currentStreak, longestStreak } = calculateStreaks(days);

  const riyadhTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(now);

  const statsBlock = [
    `- **Total Contributions (Last 12 Months):** ${calendar.totalContributions}`,
    `- **Current Streak:** ${currentStreak} day${currentStreak === 1 ? "" : "s"}`,
    `- **Longest Streak:** ${longestStreak} day${longestStreak === 1 ? "" : "s"}`,
    `- **Last Updated:** ${riyadhTime} (Riyadh)`,
  ].join("\n");

  const readmePath = path.join(process.cwd(), "README.md");
  const original = fs.readFileSync(readmePath, "utf8");

  const startMarker = "<!-- STATS:START -->";
  const endMarker = "<!-- STATS:END -->";

  if (!original.includes(startMarker) || !original.includes(endMarker)) {
    throw new Error("STATS markers not found in README.md");
  }

  const updated = original.replace(
    new RegExp(`${startMarker}[\\s\\S]*?${endMarker}`),
    `${startMarker}\n${statsBlock}\n${endMarker}`
  );

  fs.writeFileSync(readmePath, updated, "utf8");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
