# Fluid & Sediment Dynamics website

The research website of Kyle Strom's group at Virginia Tech, built with Jekyll and
hosted free on GitHub Pages. Every change you save on GitHub rebuilds the site
in about a minute.

Live site: https://kstrm.github.io (later: https://strom.cee.vt.edu)

You can edit everything in the browser: open a file on github.com, click the
pencil icon, make your change, and click **Commit changes**.

## Dashboard (the easy way)

Go to **https://kstrm.github.io/admin/** to add or edit news posts, papers,
and people with a simple form, no GitHub editing needed:

- **New post**: title, text, photos (resized automatically), YouTube/Vimeo videos,
  cover picture, and a "research project" switch for the Research page.
- **New paper**: paste the paper's link, DOI, or title and the citation fills in
  by itself (from Crossref). Add links to the data and code, and they become buttons.
  You can also add a picture that shows only in the homepage "Newest paper" box.
- **All posts / All papers**: open any existing post or paper to fix or delete it.
- **People**: add someone (with photo), edit them, change the order, or click
  **Mark as past member** to move them to the past members list.

The first time, the page walks you through making a GitHub token (a key that only
lets it save to this repository). It is stored only in that browser. Everything the
dashboard saves is a normal commit, so it can be undone from the GitHub history.
The dashboard's files are in `admin/`.

## Common tasks (by hand on GitHub)

### Add a news post
1. Upload any pictures to `assets/images/` (use the **Add file → Upload files** button).
2. In the `_posts` folder click **Add file → Create new file** and name it
   `2027-01-15-short-title.md` (date first, then a few words, joined by dashes).
3. Paste this and fill it in:

```markdown
---
title: "Field trip to the New River"
categories: ["News"]
image: /assets/images/new-river.jpg
---

Text of the post. Add pictures like this:

![](/assets/images/another-photo.jpg)

Add a YouTube video like this:

{% include youtube.html id="2LaLC_-_Sto" %}
```

The `image` shows up in the homepage photo grid, the news list, and (for projects)
on the Research page.

Optional lines for the top block:
- `tags: ["Project"]`: the post is listed under Projects on the Research page.
- `status: Active`: adds an "Active" badge on the project card.
- `video: "https://www.youtube.com/watch?v=..."`: adds a play button on the picture.
- `excerpt: "One or two sentences"`: the summary shown on cards (otherwise the first paragraph).
- `hide_from_feed: true`: keeps the post out of the homepage photo grid.

### Add a paper
Open `_data/publications.yml`, copy one block, paste it at the top and edit it.
The first entry is shown as "Newest paper" on the homepage.

### Update people
Use the People tab of the dashboard, or edit `_data/people.yml`. Move someone to past members by cutting their block and
pasting it under "Past Students and Postdocs".

### Change the homepage
Everything on the homepage is in `_data/home.yml`: the headline, the background
video, the research areas, the data and code cards, and the order of the blocks.
To switch from the photo grid (C6) to three news cards (C5), change `feed` to
`news-cards` in the `sections` list.

**Background video:** the easiest option is a short (10–30 s), muted .mp4 under
about 10 MB. Upload it to `assets/video/` and set `video_file:` to its path. Or set
`youtube_id:` to any YouTube video.

### Other pages
`research.md`, `teaching.md`, `facilities.md`, `data-code.md` and
`research-opportunities.md` are plain Markdown files.

Menu links are in `_data/navigation.yml`. Colors and fonts are at the top of
`assets/css/site.css`.

## Moving to strom.cee.vt.edu
When VT IT is ready, ask them to point `strom.cee.vt.edu` at `kstrm.github.io`
with a CNAME record. Then in this repo: Settings → Pages → Custom domain →
`strom.cee.vt.edu`, tick **Enforce HTTPS**, and change `url:` in `_config.yml`.
Post addresses match the old WordPress ones, so old links keep working.

## Preview on your own computer (optional)
```
bundle install
bundle exec jekyll serve
```
