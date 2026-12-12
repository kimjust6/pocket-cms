const POCKET_BLOGPOSTS = "blog_posts"
const POCKET_CLIMBING_POSTS = "climbing_posts"
const POCKET_COLLECTION_ADMIN_SETTINGS = "admin_settings";
const POCKET_ADMIN_GA_API_SECRET = "SECRET_GA_API_SECRET";

const GA_MEASUREMENT_ID = "G-6P8M4DJNQL";
const SITE_NAME = "The Justin Blog";
const SITE_DESCRIPTION = "Keeping a personal record of my mistakes and lessons learned as a developer.";
const DEFAULT_BASE_URL = "https://myblog.jkim.win";
const AUTHOR_NAME = "Justin Kim";
const AUTHOR_SHORT_NAME = "Justin K";
const AUTHOR_URL = "https://www.jkim.win";
const TWITTER_HANDLE = "@MatchaLatteTea";

const SITE_NAVIGATION = [
    { title: "Climbing", url: "/climbing" },
    { title: "Development", url: "/blog/posts" },
];

const SITE_SOCIALS = [
    { name: "Portfolio", url: "https://www.jkim.win" },
    { name: "GitHub", url: "https://www.github.com/kimjust6" },
    { name: "Instagram", url: "https://www.instagram.com/milklatteteas" },
    { name: "Bluesky", url: "https://bsky.app/profile/milklattetea.bsky.social" },
];



const POST_TYPE_CONFIG = {
    blog: {
        collection: POCKET_BLOGPOSTS,
        tableName: "blog_posts",
        sort: "-manualPublishDate,-created",
        dateField: "manualPublishDate",
        contentFields: ["content1", "content2"],
        searchFields: ["title", "tags", "content1", "content2"],
        routePrefix: "/blog/posts",
        sectionLabel: "Software Development",
        backLabel: "More Dev Posts",
        dateLabel: "Posted",
        heading: "The Dev Blog",
        subheading: "Explore recent insights, retrospectives, and stories.",
        searchPlaceholder: "Search blogs...",
        searchLabel: "Search blog posts",
        listTitle: `The Dev Blog | ${AUTHOR_NAME}`,
        ogTitle: "The Development Blog",
        listDescription: SITE_DESCRIPTION,
        listSiteName: SITE_NAME,
        searchSiteName: SITE_NAME,
    },
    climbing: {
        collection: POCKET_CLIMBING_POSTS,
        tableName: "climbing_posts",
        sort: "-date,-created",
        dateField: "date",
        contentFields: ["content"],
        searchFields: ["title", "location", "content", "climbType", "grade", "style"],
        routePrefix: "/climbing",
        sectionLabel: "Climbing",
        backLabel: "More Climbing",
        dateLabel: "Logged",
        heading: "The Climbing Blog",
        subheading: "A personal record of my falls, projects, and sends (on rock and in the gym).",
        searchPlaceholder: "Search climbs or locations...",
        searchLabel: "Search climbing logs",
        listTitle: `The Climbing Blog | ${AUTHOR_NAME}`,
        ogTitle: "The Climbing Blog",
        listDescription: "A personal record of my falls, projects, and sends (on rock and in the gym).",
        listSiteName: "The Climbing Blog",
        searchSiteName: "The Climbing Blog",
    },
};

/**
 * Normalize a post type flag or string to `'blog'` | `'climbing'`.
 * @param {boolean|string} typeOrBool
 * @returns {'blog'|'climbing'}
 */
function resolvePostType(typeOrBool) {
    if (typeOrBool === true || typeOrBool === "climbing") return "climbing";
    return "blog";
}

function getPostTypeConfig(typeOrBool) {
    return POST_TYPE_CONFIG[resolvePostType(typeOrBool)];
}

const IMAGE_SIZES = {
    hero: "(max-width: 1024px) 100vw, 50vw",
    grid: "(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 350px",
    detail: "(max-width: 1024px) 100vw, 896px",
};

const HERO_CARDS = [
    {
        href: "/blog/posts",
        cardClass: "mockup-code text-primary",
        prefixText: "$",
        iconName: null,
        description: "read about the lessons I have learned (from the mistakes I have made).",
    },
    {
        href: "/climbing",
        cardClass: "card text-secondary",
        prefixText: null,
        iconName: "mountain",
        description: "read about my climbing progression, projects, and (hopefully) sends",
    },
];

const STATIC_PAGES = {
    faq: {
        path: "/faq",
        name: "faq",
        heading: "Frequently Asked Questions",
        sections: [
            {
                title: "What is this site?",
                body: "A personal blog and climbing journal by Justin Kim, covering software engineering lessons, PocketBase/PocketPages experiments, and outdoor/indoor climbing logs.",
            },
            {
                title: "What stack powers it?",
                body: "Built with PocketBase, PocketPages (EJS + server-side JS hooks), Tailwind CSS, DaisyUI, and progressive Vue 3 SPA navigation.",
            },
            {
                title: "Can I subscribe via RSS?",
                body: "Yes. Use /rss.xml for all posts, /blog/rss.xml for development posts, or /climbing/rss.xml for climbing logs.",
            },
        ],
    },
    privacy: {
        path: "/privacy",
        name: "privacy",
        heading: "Privacy Policy",
        sections: [
            {
                title: "Analytics & Telemetry",
                body: "This site uses Google Analytics 4 with IP anonymization enabled (anonymize_ip) and Google Signals / ad personalization disabled. Search terms are sanitized before logging to exclude emails, URLs, or credentials.",
            },
            {
                title: "Cookies & Local Storage",
                body: 'A functional theme preference cookie and localStorage entry ("dark" or "nord") are stored to preserve your selected color theme across visits.',
            },
            {
                title: "Third-Party Embeds",
                body: "Embedded videos use youtube-nocookie.com in privacy-enhanced mode.",
            },
        ],
    },
    terms: {
        path: "/terms",
        name: "terms",
        heading: "Terms of Service",
        sections: [
            {
                title: "Content & Accuracy",
                body: "All articles, code snippets, and climbing notes reflect personal experience and are provided as-is without warranty.",
            },
            {
                title: "Acceptable Use",
                body: "You may read, share, and reference public posts with attribution. Automated scraping that degrades site availability is not permitted.",
            },
        ],
    },
};

module.exports = {
    POCKET_BLOGPOSTS,
    POCKET_CLIMBING_POSTS,
    POCKET_COLLECTION_ADMIN_SETTINGS,
    POCKET_ADMIN_GA_API_SECRET,
    GA_MEASUREMENT_ID,
    SITE_NAME,
    SITE_DESCRIPTION,
    DEFAULT_BASE_URL,
    AUTHOR_NAME,
    AUTHOR_SHORT_NAME,
    AUTHOR_URL,
    TWITTER_HANDLE,
    SITE_NAVIGATION,
    SITE_SOCIALS,
    POST_TYPE_CONFIG,
    IMAGE_SIZES,
    HERO_CARDS,
    STATIC_PAGES,
    resolvePostType,
    getPostTypeConfig,
};
