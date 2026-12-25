"""Meaning of four news signs (model 1.26.0): the headline must be about what the sign claims."""

import pytest

from geointel.risk import news_rules
from geointel.risk.news_rules import context_reject
from geointel.risk.sources import newswire

# Real stored headlines (24 November – 23 December 2026) with the English summary.
WRONG = [
    ("staged", "Zelenskyy claims first successful strike on a Russian target using a Ukrainian "
     "ballistic missile", ""),
    ("staged", "В Австрии снова арестовали украинских разведчиков : в чем их заподозрили",
     "Ukrainian intelligence officers were arrested again in Austria."),
    ("legal", "Израиль впервые намерен добиваться смертной казни по антитеррористическому закону",
     "Israel intends for the first time to seek the death penalty under a terrorism law."),
    ("legal", "Trump order curtailing birthright citizenship is blocked by second judge", ""),
    ("legal", "Croatian Court Overturns Nord Stream Suspect Extradition to Germany", ""),
    ("posture", "Guanajuato prepara operativo para acompañar a caravana migrante en diciembre",
     "Guanajuato authorities prepare an operation to escort a migrant caravan in December."),
    ("posture", "Israeli strike on a clinic in Gaza killed two aid workers", ""),
    ("posture", "Литва приостановила развертывание войск у Калининградской области",
     "Lithuania has suspended the deployment of troops near the Kaliningrad border."),
    ("posture", "Βολιβία : Στους δρόμους 1 . 300 στρατιωτικοί",
     "Bolivia: 1,300 soldiers deployed on the streets amid protests over fuel price increases."),
    ("posture", "Udhampur administration conducts blackout , air - raid mock drill", ""),
    ("repression", "Fight against Haitian gangs causes hundreds to flee their homes", ""),
    ("repression", "Israeli strike kills Hamas military chief in Gaza", ""),
    ("repression", "Immigrants fear holiday travel amid ICE crackdowns", ""),
]  # fmt: skip
RIGHT = [
    ("legal", "Gruzínská zvláštní služba oznámila přípravy Ruska k anexi neuznané Abcházie",
     "Georgia's special service reported Russian preparations to annex the unrecognised Abkhazia."),
    ("posture", "Russia is building up military forces in Kaliningrad, Zelensky says", ""),
    ("posture", "Κίνα : Πρόβα εισβολής στην Ταϊβάν σε άσκηση του Στρατού",
     "China's army held an exercise simulating an invasion of Taiwan."),
    ("posture", "Tajvan bira lokalnu vlast : Kina prijeti i šalje vojne avione",
     "China threatens Taiwan and sends military aircraft after local elections on the island."),
    ("repression", "Azerbaijan opposition leader Karimli sentenced to 17 years in prison", ""),
    ("repression", "В Албании полиция применила против протестующих слезоточивый газ", ""),
    ("repression", "Zambia bans protest against push to remove presidential term limits", ""),
    ("repression", "Un juez junta a Ziga y Luis Arce en la cárcel de San Pedro tras el caso golpe",
     "A judge jailed former president Luis Arce and Zúñiga in the coup case."),
]  # fmt: skip
# Written for the check from well-known events that are not in the stored data.
KNOWN_EVENTS = {
    "posture": [
        "Russia masses 100,000 troops near Ukraine's border",
        "Satellite images show Russian military buildup near Ukraine",
        "Россия стягивает войска к границе с Украиной",
        "Росія перекидає військову техніку до кордону",
        "China launches drills around Taiwan after Pelosi visit",
        "US aircraft carrier heads to the Middle East",
        "Venezuela moves armoured vehicles to Guyana border",
        "Serbia puts army on highest alert near Kosovo",
        "Poland to station 10,000 soldiers on the Belarus border",
        "Pakistan reinforces border posts after Indian warning",
    ],
    "repression": [
        "Navalny jailed for two and a half years",
        "Imran Khan arrested outside Islamabad court",
        "Georgian police use water cannon against pro-EU protesters",
        "Mali's junta dissolves all political parties",
        "Venezuelan opposition leader Machado barred from running",
        "Полиция задержала более 1000 человек на акциях протеста",
        "Kremlin critic Kara-Murza gets 25 years",
    ],
    "legal": [
        "Putin recognises independence of Donetsk and Luhansk",
        "Russian parliament approves use of military force abroad",
        "Госдума приняла обращение о признании ДНР и ЛНР",
        "Venezuela votes in referendum to claim Essequibo",
        "Knesset backs applying sovereignty to the West Bank",
        "Azerbaijan's parliament declares state of war",
    ],
    "staged": [
        "US says Russia is planning false-flag operation as pretext to invade Ukraine",
        "Kyiv denies shelling kindergarten, calls it a Russian provocation",
        "СБУ: россияне готовят инсценировку обстрела в Херсоне",
        "Shelling of Kursk border post was staged, Ukraine says",
    ],
}
OTHER_STORIES = {
    "posture": [
        "Russian missiles hit Kharkiv apartment block",
        "Finland closes border crossings with Russia",
        "Soldiers patrol streets of Quito amid gang violence",
        "Russia says some troops returning to bases after drills",
        "Troops withdraw from Syrian city under deal",
    ],
    "repression": [
        "Former president convicted of embezzlement",
        "Coalition airstrike kills militant commander",
        "Court acquits former prime minister",
        "Prison riot leaves 12 dead in Ecuador",
    ],
    "legal": ["Supreme Court strikes down tariffs", "EU adopts 20th sanctions package"],
    "staged": ["Car bomb kills general in Moscow", "Theatre stages new play about war"],
}


@pytest.mark.parametrize(("sign", "headline", "summary"), WRONG)
def test_stored_headlines_about_something_else_are_dropped(sign, headline, summary):
    assert context_reject(sign, headline, summary)


@pytest.mark.parametrize(("sign", "headline", "summary"), RIGHT)
def test_stored_headlines_about_the_sign_stay(sign, headline, summary):
    assert context_reject(sign, headline, summary) is None


@pytest.mark.parametrize(("sign", "text"), [(k, t) for k, v in KNOWN_EVENTS.items() for t in v])
def test_known_events_are_not_missed(sign, text):
    assert context_reject(sign, text) is None


@pytest.mark.parametrize(("sign", "text"), [(k, t) for k, v in OTHER_STORIES.items() for t in v])
def test_other_stories_are_dropped(sign, text):
    assert context_reject(sign, text)


def test_other_signs_and_the_talks_rule_are_unchanged():
    assert set(news_rules.MEANING) == {"posture", "repression", "legal", "staged"}
    assert context_reject("unrest", "Israeli strike kills five in Gaza") is None
    assert context_reject("mobilization", "Supreme Court strikes down tariffs") is None
    talks = "Russia and Ukraine agree ceasefire as troops move from the front"
    assert context_reject("posture", talks) == "negotiation_context"
    # The summary never helps a last-stage sign: its words must be in the headline.
    assert context_reject("airspace", "Посла вызвали в МИД", "Airspace closed") == "no_sign_words"
    assert context_reject("posture", "") is None  # no headline kept: judged as before


def test_the_cache_is_cleaned_with_the_summary():
    def entry(headline, summary, url):
        return {
            "date": "2026-12-20", "country": "CHN", "sign": "posture", "headline": headline,
            "summary_en": summary, "summary_ru": "", "url": url, "domain": "x.org",
        }  # fmt: skip

    drill = entry("Κίνα : Πρόβα εισβολής", "China's army held an exercise.", "https://x.org/1")
    strike = entry("Κίνα", "A storm hit the coast.", "https://x.org/2")
    assert newswire.merge([drill, strike], [], "2026-12-01") == [drill]
