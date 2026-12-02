"""Deterministic story generator used when the language model is unavailable
or keeps returning invalid stories. No randomness beyond a generator seeded
from the request, so the same prompt always gives the same story."""
from __future__ import annotations

import hashlib
import random
import re
from typing import Any

# Scene roles in story order, and which of them are used for each length.
BEATS = ["intro", "mentor", "struggle", "setback", "help", "practice", "success", "lesson"]
BEATS_BY_COUNT = {
    2: ["intro", "success"],
    3: ["intro", "struggle", "success"],
    4: ["intro", "struggle", "practice", "success"],
    5: ["intro", "struggle", "help", "practice", "success"],
    6: ["intro", "struggle", "setback", "help", "practice", "success"],
    7: ["intro", "mentor", "struggle", "setback", "help", "practice", "success"],
    8: BEATS,
}
BEAT_PLACE = {"intro": "main", "mentor": "main", "struggle": "home", "setback": "main", "help": "outside", "practice": "quiet", "success": "main", "lesson": "outside"}
BEAT_TITLES = {"intro": "The dream", "mentor": "A good question", "struggle": "Hard times", "setback": "A bad day", "help": "A helping hand", "practice": "Practice", "success": "Success", "lesson": "The lesson"}

# Each beat: variants of (narration, [(who, text, emotion, action), ...]).
# {hero} / {helper} are names, {goal} completes "to ...".
SCRIPT: dict[str, list[tuple[str, list[tuple[str, str, str, str]]]]] = {
    "intro": [
        ("{hero} had one big wish: to {goal}.", [("hero", "One day, I will {goal}!", "happy", "waving")]),
        ("More than anything, {hero} wanted to {goal}.", [("hero", "I really want to {goal}.", "thinking", "thinking")]),
    ],
    "mentor": [
        ("", [("helper", "What do you want most, {hero}?", "neutral", "talking"), ("hero", "I want to {goal}.", "happy", "talking"), ("helper", "Then start today. Small steps count.", "happy", "pointing")]),
        ("", [("helper", "Tell me your dream, {hero}.", "happy", "talking"), ("hero", "My dream is to {goal}.", "happy", "talking"), ("helper", "A good dream needs hard work.", "neutral", "pointing")]),
    ],
    "struggle": [
        ("But it was harder than {hero} thought.", [("hero", "This is so hard. Where do I even begin?", "sad", "thinking")]),
        ("The first days were not easy.", [("hero", "Why is this so difficult?", "sad", "thinking")]),
    ],
    "setback": [
        ("The first try did not go well.", [("hero", "I failed. Maybe I should give up.", "crying", "crying")]),
        ("Then came a very bad day.", [("hero", "Nothing works. I am not good enough.", "sad", "crying")]),
    ],
    "help": [
        ("", [("helper", "Do not give up, {hero}. I will help you.", "happy", "talking"), ("hero", "Thank you, {helper}. Let us try again!", "happy", "clapping")]),
        ("", [("helper", "Everyone fails at first. Try once more.", "neutral", "pointing"), ("hero", "You are right. I will try again.", "happy", "talking")]),
    ],
    "practice": [
        ("Day after day, {hero} kept trying.", [("hero", "A little better every day.", "thinking", "thinking")]),
        ("So {hero} practised, again and again.", [("hero", "One more time. I can do this.", "neutral", "talking")]),
    ],
    "success": [
        ("And at last, the hard work paid off.", [("hero", "I did it! I really did it!", "laughing", "jumping"), ("helper", "I knew you could, {hero}!", "happy", "clapping")]),
        ("Then, one day, it finally happened.", [("hero", "Look! It worked!", "surprised", "jumping"), ("helper", "Well done, {hero}!", "happy", "clapping")]),
    ],
    "lesson": [
        ("Keep going, and your dream can come true too.", [("hero", "Never stop trying!", "happy", "waving")]),
        ("Big dreams grow from small steps.", [("hero", "Start today, just like I did!", "happy", "waving")]),
    ],
}

THEMES: list[dict[str, Any]] = [
    {
        "id": "school",
        "keywords": ["school", "student", "pupil", "study", "exam", "test", "class", "teacher", "homework", "learn", "read", "lesson", "grade"],
        "goals": ["pass the big exam", "become the best reader in class", "learn something new every day"],
        "heroes": ["schoolboy", "schoolgirl"],
        "helpers": ["teacher"],
        "places": {"main": "classroom", "home": "bedroom", "outside": "school", "quiet": "library"},
    },
    {
        "id": "work",
        "keywords": ["work", "job", "office", "business", "career", "developer", "programmer", "engineer", "code", "coding", "app", "boss", "company", "startup", "money", "success"],
        "goals": ["build an amazing app", "start a great career", "become a great developer"],
        "heroes": ["office-worker", "young-woman", "young-man"],
        "helpers": ["young-woman", "young-man", "office-worker"],
        "places": {"main": "office", "home": "living-room", "outside": "city", "quiet": "library"},
    },
    {
        "id": "friendship",
        "keywords": ["friend", "friendship", "play", "lonely", "kind", "kindness", "share", "bully", "together", "team", "game"],
        "goals": ["make a true friend", "be brave and say hello"],
        "heroes": ["schoolgirl", "schoolboy"],
        "helpers": ["schoolboy", "schoolgirl"],
        "places": {"main": "park", "home": "living-room", "outside": "street", "quiet": "school"},
    },
    {
        "id": "health",
        "keywords": ["health", "healthy", "sick", "ill", "doctor", "hospital", "exercise", "sport", "run", "strong", "fit", "sleep", "food", "eat"],
        "goals": ["get strong and healthy again", "run a whole race"],
        "heroes": ["young-man", "young-woman"],
        "helpers": ["young-woman", "young-man"],
        "places": {"main": "hospital", "home": "bedroom", "outside": "park", "quiet": "living-room"},
    },
    {
        "id": "dream",
        "keywords": [],
        "goals": ["make a big dream come true", "do something truly great"],
        "heroes": ["young-man", "young-woman", "schoolboy", "schoolgirl"],
        "helpers": ["teacher", "young-woman", "young-man"],
        "places": {"main": "village", "home": "living-room", "outside": "street", "quiet": "library"},
    },
]

# Words in the prompt that pick a character (first match becomes the hero).
CHARACTER_WORDS = [
    ("rabbit", ["rabbit", "bunny", "hare"]),
    ("dog", ["dog", "puppy"]),
    ("cat", ["cat", "kitten", "kitty"]),
    ("turtle", ["turtle", "tortoise"]),
    ("lion", ["lion", "lioness"]),
    ("elephant", ["elephant"]),
    ("monkey", ["monkey", "ape", "chimp"]),
    ("bird", ["bird", "chick", "parrot", "sparrow", "birdie"]),
    ("schoolboy", ["boy", "son", "schoolboy", "brother"]),
    ("schoolgirl", ["girl", "daughter", "schoolgirl", "sister"]),
    ("grandma", ["grandma", "grandmother", "granny", "nana", "grandparent", "elderly"]),
    ("teacher", ["teacher"]),
    ("office-worker", ["worker", "employee", "developer", "programmer", "engineer", "businessman", "manager"]),
    ("young-woman", ["woman", "mother", "mom", "mum", "lady", "wife", "she"]),
    ("young-man", ["man", "father", "dad", "guy", "husband", "he"]),
]
NAMES = {
    "rabbit": ["Bun", "Clover", "Hazel", "Pip"],
    "dog": ["Buddy", "Max", "Rocky", "Scout"],
    "cat": ["Luna", "Misty", "Cleo", "Nala"],
    "turtle": ["Shelly", "Timo", "Moss", "Otis"],
    "lion": ["Leo", "Simon", "Rory", "Kofi"],
    "elephant": ["Ellie", "Jumbo", "Tembo", "Nelly"],
    "monkey": ["Coco", "Milo", "Kiki", "Bobo"],
    "bird": ["Tweety", "Skye", "Robin", "Piper"],
    "schoolboy": ["Sam", "Leo", "Ben", "Tom"],
    "schoolgirl": ["Mia", "Lily", "Anna", "Zoe"],
    "young-man": ["Jack", "Alex", "Daniel", "Ryan"],
    "young-woman": ["Emma", "Sara", "Nina", "Kate"],
    "grandma": ["Grandma", "Granny", "Nana"],
    "teacher": ["Ms. Lee", "Ms. Park", "Ms. Rose"],
    "office-worker": ["Mr. Hall", "David", "Mark", "Peter"],
}
PLACE_WORDS = ["classroom", "school", "bedroom", "living-room", "office", "street", "village", "country-road", "city", "park", "hospital", "restaurant", "library"]
LEAD_IN = re.compile(r"^(please\s+)?((make|create|write|generate|give|tell|show)\s+(me\s+)?)?(((a|an|the)\s+)?((short|funny|sad|little|motivational|inspiring|cartoon|animated)\s+)*(video|story|cartoon|animation|reel|tale|clip|short)\s+)?((about|of|on|where|in which|for)\s+)?", re.I)


def _words(prompt: str) -> list[str]:
    return re.findall(r"[a-z]+(?:-[a-z]+)*", prompt.lower())


def _topic(prompt: str) -> str:
    """The prompt without the 'make me a video about' lead-in, one line, at most ~90 characters."""
    text = " ".join(prompt.split())
    text = LEAD_IN.sub("", text, count=1).strip(" .!?,;:\"'")
    if len(text) > 90:
        text = text[:90].rsplit(" ", 1)[0]
    return text


def _title(topic: str) -> str:
    words = re.findall(r"[A-Za-z0-9']+", topic)
    while words and words[0].lower() in ("a", "an", "the"):
        words = words[1:]
    title = " ".join(w if w.isupper() else w.capitalize() for w in words[:6])
    return title[:60] or "A Short Story"


def generate(prompt: str, scene_count: int, catalog: dict[str, Any]) -> dict[str, Any]:
    scene_count = max(2, min(8, scene_count))
    normalised = " ".join(prompt.lower().split())
    rng = random.Random(int.from_bytes(hashlib.sha256(f"{normalised}|{scene_count}".encode("utf-8")).digest()[:8], "big"))
    words = _words(prompt)
    word_set = set(words)
    characters = {c["id"] for c in catalog["characters"]}
    backgrounds = {b["id"] for b in catalog["backgrounds"]}

    theme = max(THEMES, key=lambda t: sum(1 for k in t["keywords"] if k in word_set))
    if not any(k in word_set for k in theme["keywords"]):
        theme = THEMES[-1]

    mentioned = sorted(((min(words.index(w) for w in ws if w in word_set), cid) for cid, ws in CHARACTER_WORDS if word_set & set(ws) and cid in characters))
    hero = mentioned[0][1] if mentioned else rng.choice([c for c in theme["heroes"] if c in characters] or sorted(characters))
    others = [cid for _, cid in mentioned[1:] if cid != hero]
    helper = others[0] if others else rng.choice([c for c in theme["helpers"] if c in characters and c != hero] or [c for c in sorted(characters) if c != hero] or [hero])
    hero_name = rng.choice(NAMES.get(hero, ["Sam"]))
    helper_name = rng.choice([n for n in NAMES.get(helper, ["Alex"]) if n != hero_name] or ["Alex"])
    goal = rng.choice(theme["goals"])

    places = dict(theme["places"])
    for w in words:  # a place named in the prompt becomes the main location
        candidate = "living-room" if w in ("home", "house") else w
        if candidate in PLACE_WORDS and candidate in backgrounds:
            places["main"] = candidate
            break

    topic = _topic(prompt)
    fill = {"hero": hero_name, "helper": helper_name, "goal": goal}
    ids = {"hero": hero, "helper": helper}
    scenes: list[dict[str, Any]] = []
    for beat in BEATS_BY_COUNT[scene_count]:
        narration, lines = rng.choice(SCRIPT[beat])
        background = places[BEAT_PLACE[beat]]
        scenes.append({
            "title": BEAT_TITLES[beat],
            "background": background if background in backgrounds else sorted(backgrounds)[0],
            "narration": narration.format(**fill),
            "lines": [{"speaker": ids[who], "text": text.format(**fill), "emotion": emotion, "action": action} for who, text, emotion, action in lines if ids[who] != hero or who == "hero"],
        })
    if topic and len(scenes[0]["narration"]) + len(topic) < 200:
        first = topic.split(" ", 1)[0]
        if first.lower() in ("a", "an", "the", "how", "why", "when", "my", "our", "two", "three"):  # keep names capitalised
            topic = topic[0].lower() + topic[1:]
        scenes[0]["narration"] = f"A story about {topic}. {scenes[0]['narration']}"

    speaking = {line["speaker"] for s in scenes for line in s["lines"]}
    cast = [{"id": hero, "name": hero_name}] + ([{"id": helper, "name": helper_name}] if helper in speaking and helper != hero else [])
    return {"title": _title(topic), "characters": cast, "scenes": scenes}
