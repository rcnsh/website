import { deadline, ensureOk, githubHeaders } from "./upstream";
import { env } from "cloudflare:workers";
import { cached } from "./cache";
import { site } from "./site";

const GITHUB_API = "https://api.github.com";

export type ContributionDay = {
  date: string;
  count: number;
  level: number;
};

type Contributions = {
  total: number;
  weeks: ContributionDay[][];
};

const LEVELS: Record<string, number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const CONTRIBUTIONS_QUERY = `
  query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays { date contributionCount contributionLevel }
          }
        }
      }
    }
  }
`;

export async function getContributions(): Promise<Contributions | null> {
  if (!env.GITHUB_TOKEN) return null;

  return cached(
    `github:contributions:${site.githubUser}`,
    60 * 60,
    async () => {
      const response = await fetch(`${GITHUB_API}/graphql`, {
        method: "POST",
        headers: { ...githubHeaders(env.GITHUB_TOKEN), "Content-Type": "application/json" },
        body: JSON.stringify({
          query: CONTRIBUTIONS_QUERY,
          variables: { login: site.githubUser },
        }),
        signal: deadline(),
      });

      ensureOk(response, "GitHub GraphQL");

      const json = (await response.json()) as {
          data?: {
            user?: {
              contributionsCollection?: {
                contributionCalendar?: {
                  totalContributions: number;
                  weeks: {
                    contributionDays: {
                      date: string;
                      contributionCount: number;
                      contributionLevel: string;
                    }[];
                  }[];
                };
              };
            };
          };
        };

      const calendar =
        json.data?.user?.contributionsCollection?.contributionCalendar;
      if (!calendar) throw new Error("GitHub GraphQL returned no contribution calendar");

      return {
        total: calendar.totalContributions,
        weeks: calendar.weeks.map((week) =>
          week.contributionDays.map((day) => ({
            date: day.date,
            count: day.contributionCount,
            level: LEVELS[day.contributionLevel] ?? 0,
          })),
        ),
      };
    },
    { maxStaleSeconds: 60 * 60 * 24 },
  );
}

type Repo = {
  name: string;
  description: string | null;
  url: string;
  stars: number;
  language: string | null;
  updatedAt: string;
};

async function getRepos(): Promise<Repo[]> {
  return cached(`github:repos:${site.githubUser}`, 60 * 30, async () => {
    const response = await fetch(
      `${GITHUB_API}/users/${site.githubUser}/repos?per_page=100&sort=updated`,
      { headers: githubHeaders(env.GITHUB_TOKEN), signal: deadline() },
    );
    ensureOk(response, "GitHub repos");

    const repos = (await response.json()) as {
      name: string;
      description: string | null;
      html_url: string;
      stargazers_count: number;
      language: string | null;
      updated_at: string;
      fork: boolean;
      archived: boolean;
    }[];

    return repos
      .filter((repo) => !repo.fork && !repo.archived)
      .map((repo) => ({
        name: repo.name,
        description: repo.description,
        url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        updatedAt: repo.updated_at,
      }));
  });
}

export async function getFeaturedRepos(
  pinned: readonly string[],
  limit: number,
): Promise<Repo[]> {
  const repos = await getRepos();
  const byName = new Map(repos.map((repo) => [repo.name.toLowerCase(), repo]));

  const featured: Repo[] = [];
  for (const name of pinned) {
    const repo = byName.get(name.toLowerCase());
    if (repo) {
      featured.push(repo);
      byName.delete(name.toLowerCase());
    }
  }

  for (const repo of repos) {
    if (featured.length >= limit) break;
    if (byName.has(repo.name.toLowerCase())) featured.push(repo);
  }

  return featured.slice(0, limit);
}

export type Profile = {
  followers: number;
  publicRepos: number;
  createdAt: string;
};

export async function getProfile(): Promise<Profile> {
  return cached(`github:profile:${site.githubUser}`, 60 * 60, async () => {
    const response = await fetch(`${GITHUB_API}/users/${site.githubUser}`, {
      headers: githubHeaders(env.GITHUB_TOKEN),
      signal: deadline(),
    });
    ensureOk(response, "GitHub profile");

    const user = (await response.json()) as {
      followers: number;
      public_repos: number;
      created_at: string;
    };

    return {
      followers: user.followers,
      publicRepos: user.public_repos,
      createdAt: user.created_at,
    };
  });
}
