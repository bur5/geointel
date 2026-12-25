"""Germany's level read from the text of a country page (docs/germany-advice-rule.md).

The sentences and the HTML are real: read from the ministry's open data on 24 December 2026.
"…" marks where the reading service shortened a sentence. The level next to each country is what
a person reads on the page, noted before the rule was run on it."""

import pytest

from geointel.risk.sources import german_advice as ga

# Names as the ministry's list writes them, own and those of countries named on other pages.
LISTED = {
    "AFG": "Afghanistan", "ARE": "Vereinigte Arabische Emirate", "BDI": "Burundi",
    "BEN": "Benin", "BFA": "Burkina Faso", "BHR": "Bahrain", "BIH": "Bosnien und Herzegowina",
    "CMR": "Kamerun", "COD": "Demokratische Republik Kongo", "COG": "Republik Kongo",
    "COL": "Kolumbien", "CUB": "Kuba", "DNK": "Dänemark", "DOM": "Dominikanische Republik",
    "DZA": "Algerien", "ECU": "Ecuador", "ERI": "Eritrea", "ETH": "Äthiopien", "GAB": "Gabun",
    "GEO": "Georgien", "GIN": "Guinea",
    "GNB": "Guinea-Bissau", "GTM": "Guatemala", "HTI": "Haiti", "IDN": "Indonesien",
    "IRN": "Iran", "IRQ": "Irak", "ISR": "Israel", "JOR": "Jordanien",
    "KOR": "Republik Korea (Südkorea)", "KWT": "Kuwait", "LBN": "Libanon", "LKA": "Sri Lanka",
    "MAR": "Marokko", "MDA": "Moldau, Republik", "MDG": "Madagaskar", "MLI": "Mali",
    "MOZ": "Mosambik", "MRT": "Mauretanien", "NER": "Niger", "NGA": "Nigeria", "OMN": "Oman",
    "PAK": "Pakistan", "PNG": "Papua-Neuguinea",
    "PRK": "Demokratische Volksrepublik Korea (Nordkorea)", "QAT": "Katar", "RWA": "Ruanda",
    "SWE": "Schweden", "TCD": "Tschad", "TJK": "Tadschikistan", "TLS": "Timor-Leste",
    "TUN": "Tunesien",
    "UGA": "Uganda", "USA": "USA/Vereinigte Staaten", "VEN": "Venezuela", "ZAF": "Südafrika",
}  # fmt: skip

PAGES = [
    # The whole country, without any flag in the open data.
    ("BHR", 3, False, ["Von Reisen nach Bahrain wird dringend abgeraten."]),
    ("KWT", 3, False, ["Von Reisen nach Kuwait wird dringend abgeraten."]),
    ("CUB", 3, False, ["Von Reisen nach Kuba wird derzeit dringend abgeraten."]),
    ("PRK", 3, False,
     ["Von Reisen in die Demokratische Volksrepublik Korea wird dringend abgeraten."]),
    ("QAT", 3, False, ["Von Reisen nach Katar wird abgeraten."]),
    ("ARE", 3, False,
     ["Von nicht notwendigen Reisen in die Vereinigten Arabischen Emirate wird abgeraten."]),
    # Some areas by name and "the rest of the country".
    ("ISR", 3, True,
     ["Vor Reisen in den Gazastreifen und in das Westjordanland (mit Ausnahme von Ost-Jerusalem) "
      "wird gewarnt.",
      "Von Reisen in andere Landesteile Israels sowie nach Ost-Jerusalem wird abgeraten."]),
    ("LBN", 3, True,
     ["Vor Reisen in den Süden Libanons (alle Gebiete südlich der Küstenortschaft Jiyeh) … wird "
      "gewarnt.", "Von Reisen in andere Landesteile Libanons wird dringend abgeraten."]),
    ("COD", 3, True,
     ["Vor Reisen in die folgenden Provinzen und Gebiete wird gewarnt:",
      "Von nicht notwendigen Reisen in die übrigen Landesteile der Demokratischen Republik Kongo "
      "… Hauptstadt Kinshasa wird abgeraten."]),
    ("VEN", 3, True,
     ["Vor Reisen in die Bundesstaaten an der Grenze zu Kolumbien (mit Ausnahme der Sta…rasilien "
      "und Guayana wird gewarnt.",
      "Von Reisen in die anderen Landesteile Venezuelas wird derzeit abgeraten."]),
    ("ERI", 3, True,
     ["Vor Reisen in die Grenzgebiete zu den Nachbarstaaten wird gewarnt.",
      "Von Reisen in alle anderen Gebiete Eritreas wird abgeraten."]),
    ("NGA", 3, True,
     ["Vor Reisen in die folgenden Bundesstaaten und Regionen wird gewarnt:",
      "Von Reisen in die folgenden Bundesstaaten wird mit Ausnahme der jeweiligen Haupt…auf dem "
      "Luftweg dringend abgeraten:",
      "Von nicht notwendigen Reisen in alle ausgenommenen und nicht genannten Gebiete Nigerias "
      "N…s Großraums Ibadan - wird abgeraten."]),
    ("ETH", 3, True,
     ["Vor Reisen in die folgenden Regionen und Gebiete wird gewarnt:",
      "Von nicht notwendigen Reisen in alle übrigen Gebiete Äthiopiens – inklusive …tstadt Addis "
      "Abeba, wird abgeraten.",
      "Vor Reisen in Teilbereiche des Regionalstaates Oromia (Zonen westlich von A…rigen Zonen "
      "Oromias wird abgeraten."]),
    ("TCD", 3, True,
     ["Vor Reisen in folgende Regionen bzw. Gebiete wird gewarnt:",
      "Von nicht notwendigen Reisen in alle anderen Regionen und Provinzen Tschads…uptstadt "
      "N'Djamena, wird abgeraten."]),
    ("JOR", 3, True,
     ["Von Reisen in das unmittelbare syrisch-jordanische Grenzgebiet sowie i… Irak wird dringend "
      "abgeraten.",
      "Von nicht notwendigen Reisen in andere Landesteile Jordaniens wird abgeraten."]),
    # The whole country except two cities, as the UK "whole country" advice.
    ("BFA", 4, True,
     ["Vor Reisen nach Burkina Faso - mit Ausnahme von Ouagadougou und Bobo-Dioulasso - wird "
      "gewarnt."]),
    # Parts only: they must not raise the whole country.
    ("UGA", 2, True,
     ["Von nicht notwendigen Reisen in den Semliki-Nationalpark wird derzeit dringend abgeraten.",
      "Von nicht notwendigen Reisen in das übrige Grenzgebiet zur Demokratischen Republik Kongo "
      "(…publik Kongo (20 km zum Grenzverlauf) wird derzeit abgeraten."]),
    ("PNG", 2, True,
     ["Von nicht notwendigen Reisen in die Hochlandprovinzen von Papua-Neuguinea … und auf die "
      "Insel Bougainville wird abgeraten."]),
    ("BDI", 2, True,
     ["Von Reisen in das übrige Grenzgebiet zu Ruanda sowie in den Kibira Nationalpark wird "
      "abgeraten."]),
    ("OMN", 2, True,
     ["Von Reisen in die Exklave Musandam an der Straße von Hormuz und in die unmittelbare "
      "Grenzregion zu Jemen wird abgeraten."]),
    ("TJK", 2, True,
     ["Von Reisen in alle grenznahen Gebiete zu Afghanistan wird dringend abgeraten."]),
    ("IDN", 2, True,
     ["Von nicht unbedingt erforderlichen Reisen in fünf der sechs Provinzen des indone…und Papua "
      "Selatan) wird abgeraten."]),
    ("PAK", 2, True,
     ["Vor Ein- und Ausreisen auf dem Landweg von und nach Iran sowie Afghanistan wird gewarnt.",
      "Von Reisen in den pakistanisch verwalteten Teil Kaschmirs (Azad Jammu and K…rnung gilt, "
      "wird derzeit abgeraten."]),
    ("ECU", 2, True,
     ["Von nicht notwendigen Reisen in das unmittelbare Grenzgebiet zu Kolumbien wird, mit "
      "Ausnahme des Grenzübergangs Tulcán, abgeraten.",
      "Von nicht notwendigen Reisen nach Esmeraldas (Stadt), Guayaquil südlich … sowie Durán wird "
      "weiterhin abgeraten."]),
    ("GEO", 2, True,
     ["Von Reisen nach Abchasien, Südossetien und in die unmittelbare Nähe der Konfliktregionen "
      "wird dringend abgeraten."]),
    ("DZA", 2, True,
     ["Von nicht notwendigen Reisen in alle sonstigen algerischen Saharagebiete … in ländliche "
      "Gebiete und Bergregionen wird abgeraten."]),
    # Nothing about travelling to the country: another country, food, papers, cars, beaches.
    ("DOM", 1, False, ["Von Reisen auf dem Landweg nach Haiti wird dringend abgeraten."]),
    ("DNK", 1, False, ["Von Individualreisen außerhalb der größeren Städte wird abgeraten."]),
    ("SWE", 1, False,
     ["Die schwedische Lebensmittelbehörde (livsmedelsverket) rät jedoch nicht allgemein vom "
      "Verzehr von Beeren und Pilzen ab."]),
    ("BIH", 1, False,
     ["Von der Einreise mit einem als gestohlen/verloren gemeldeten und wieder aufgefun…sedokument "
      "wird dringend abgeraten."]),
    ("ZAF", 1, False,
     ["Vom Besuch der Innenstädte (CBD) von Johannesburg, Pretoria, Port Eliz…g von der Tageszeit "
      "abgeraten."]),
    ("LKA", 1, False,
     ["Von der Anmietung von Fahrzeugen ohne lokalen Fahrer, insbesondere von Tuk-Tuks, wird "
      "abgeraten."]),
    ("TLS", 1, False,
     ["Vor Mitnahme/Transport oder Aufbewahrung von Gegenständen für Dritte ohne Kenntnis des "
      "Inhalts wird gewarnt."]),
    ("GTM", 1, False,
     ["In Guatemala-Stadt, insbesondere in den Geschäfts- und Ausgehvierteln …iehe Sicherheit- "
      "Kriminalität."]),
]  # fmt: skip


@pytest.mark.parametrize("iso3,level,partial,lines", PAGES, ids=[p[0] for p in PAGES])
def test_level_from_real_sentences(iso3, level, partial, lines):
    found, part, quote = ga.read("\n".join(lines), iso3, LISTED)
    assert (found, part) == (level, partial)
    assert (quote in lines) if level > 1 else quote is None


BAHRAIN = """<div><blockquote class="info-box"><p><strong>Die Sicherheitslage in Ihrem Reiseland
kann sich schnell verändern - wir empfehlen Ihnen:</strong><br/>- Abonnieren Sie unseren
<a href="x">Newsletter</a></p></blockquote><h2>Aktuelles</h2><p><strong>Von Reisen nach Bahrain
wird dringend abgeraten.</strong></p><h3><span>Sicherheitslage in der Region</span></h3>
<ul class="rte--list"><li><span>Überprüfen Sie vor diesem Hintergrund etwaige Reiseabsichten in
oder über die Region. </span></li></ul><h2>Sicherheit</h2><p><strong>Von Reisen nach Bahrain wird
dringend abgeraten.</strong></p><p>Siehe <em>Aktuelles</em></p><h3>Terrorismus</h3>"""

MOZAMBIQUE = """<h2>Sicherheit - Teilreisewarnung</h2>
<p><strong>Vor Reisen in die</strong></p>
<ul class="rte__unordered-list--bullet-hyphen rte--list">
<li><strong>Provinz Cabo Delgado, in alle Distrikte, </strong>außer Pemba,</li>
<li class="ck-list-marker-bold"><strong>Provinz Nampula, in die Distrikte Memba und Erati,</strong>
</li><li class="ck-list-marker-bold"><strong>Provinz Niassa, in die Distrikte Mecula und Marrupa,
</strong></li></ul><p><strong>wird gewarnt.</strong></p><h3>Terrorismus</h3>"""

CAMEROON = """<h2>Sicherheit</h2><p><strong>Vor Reisen </strong></p>
<ul><li><strong>in die Region Extrême-Nord</strong>,</li>
<li><strong>in die Grenzgebiete zu Nigeria, Tschad und zur Zentralafrikanischen Republik </strong>
(jeweils auf der gesamten Länge der Grenzen),</li>
<li><strong>in die anglophonen</strong> <strong>Regionen North-West und South-West</strong> und</li>
<li><span><strong>zur Halbinsel Bakassi und Umgebung</strong></span></li></ul>
<p><strong>wird</strong> <strong>gewarnt.</strong></p>
<p><strong>Deutschen Staatsangehörigen wird empfohlen, die Region Extrême-Nord zu verlassen.
</strong></p><p><span><strong>Von Reisen in die Regionen Adamaoua und Nord</strong> <strong>wird
abgeraten.</strong></span></p><h2>Reiseinfos</h2>
<p>Von ihrer Nutzung wird dringend abgeraten.</p>"""

TUNISIA = """<h2>Sicherheit</h2><p><strong>Von Reisen</strong></p><ul class="rte--list">
<li><strong>in das Gebiet südlich bzw. südöstlich einer Linie, die … Ghilane – Tataouine bis Zarzis
führt,</strong></li><li><strong>das unmittelbare Grenzgebiet zu Algerien und insbesondere in …
einschließlich der Provinz Kasserine sowie</strong></li><li><strong>individuellen, nicht
organisierten Wüstentouren</strong></li></ul><p><strong>wird abgeraten</strong>.</p>"""

BENIN = """<h2>Sicherheit - Teilreisewarnung</h2><p><strong>Von Reisen</strong></p>
<ul><li>in die Departements Atakora und Alibori nördlich der Linie … (und Umgebung), Segbana und
Kandi),</li><li>im gesamten Grenzgebiet zu Nigeria im Departement Borgou (einschließlich … der Orte
Kalalé und Nikki).</li></ul><p><strong>wird dringend abgeraten, </strong><span><strong>siehe auch
</strong></span><a href="x"><strong>Togo</strong></a><strong>.</strong></p>"""


def _page(html: str) -> str:
    return html.replace("\n", " ")


@pytest.mark.parametrize(
    "iso3,html,level,partial",
    [
        ("BHR", BAHRAIN, 3, False),
        ("MOZ", MOZAMBIQUE, 2, True),
        ("CMR", CAMEROON, 2, True),
        ("BEN", BENIN, 2, True),
        ("TUN", TUNISIA, 2, True),
    ],
)
def test_level_from_a_real_page(iso3, html, level, partial):
    text = ga.safety_text(_page(html))
    assert ga.read(text, iso3, LISTED)[:2] == (level, partial)


def test_a_sentence_broken_by_a_list_is_put_together():
    found = ga.advice(ga.safety_text(_page(CAMEROON)), ("Kamerun",))
    assert [(a.scope, a.kind) for a in found] == [("part", "warning"), ("part", "against")]
    assert found[0].sentence.startswith("Vor Reisen in die Region Extrême-Nord")
    assert found[0].sentence.endswith("Bakassi und Umgebung wird gewarnt.")
    # The items of a list with a full stop in them, as on Benin's page.
    [benin] = ga.advice(ga.safety_text(_page(BENIN)), ("Benin",))
    assert "Kalalé und Nikki). wird dringend abgeraten" in benin.sentence
    # An unfinished line about a trip is not joined to a warning about something else.
    text = "Vor Reisen nach Gabun Impfschutz prüfen\nVor Taschendiebstahl wird gewarnt."
    assert ga.read(text, "GAB", LISTED)[0] == 1


def test_practical_sections_are_not_read():
    page = (
        "<h2>Sicherheit</h2><p>Die Lage ist ruhig.</p><h2>Reiseinfos</h2>"
        "<p>Vor Reisen nach Irak wird gewarnt, siehe Reise- und Sicherheitshinweise Irak.</p>"
        "<p>Von Reisen nach Kuwait wird abgeraten, wenn der Reisepass abgelaufen ist.</p>"
    )
    text = ga.safety_text(page)
    assert "Irak" not in text and ga.read(text, "KWT", LISTED)[0] == 1
    # Even if the cut failed, a warning about Iraq says nothing about Kuwait.
    line = "Vor Reisen nach Irak wird gewarnt, siehe Reise- und Sicherheitshinweise Irak."
    assert ga.read(line, "KWT", LISTED)[0] == 1 and ga.read(line, "IRQ", LISTED)[0] == 4


@pytest.mark.parametrize("content", ["", None, "<p>Service unavailable</p>", "<h2>Error</h2>"])
def test_an_answer_without_a_safety_part_is_not_a_calm_country(content):
    assert ga.safety_text(content) is None


# Wordings of the rule that no page used on 24 December 2026 (written by hand, not quotes).
@pytest.mark.parametrize(
    "line,level",
    [
        ("Von nicht unbedingt erforderlichen Reisen nach Kuba wird bis auf Weiteres abgeraten.", 3),
        ("Von allen nicht notwendigen, touristischen Reisen nach Kuba wird derzeit abgeraten.", 3),
        ("Das Auswärtige Amt rät derzeit dringend von Reisen nach Kuba ab.", 3),
        ("Es wird dringend davon abgeraten, nach Kuba zu reisen.", 3),
        ("Abgeraten wird bis auf Weiteres von Reisen nach Kuba.", 3),
        ("Von Reisen in das gesamte Land wird abgeraten.", 3),
        ("Von Reisen nach Kuba wird mit Ausnahme von Havanna abgeraten.", 3),
        ("Das Auswärtige Amt warnt vor Reisen nach Kuba.", 4),
        ("Vor Reisen nach Kuba wird gewarnt.", 4),
        ("Von Reisen in den Osten Kubas wird abgeraten.", 2),
        ("Von Reisen in das Grenzgebiet wird abgeraten.", 2),
        ("Von Reisen nach Kuba wird nicht mehr abgeraten.", 1),
        ("Von Reisen nach Kuba wurde im Frühjahr abgeraten.", 1),
        ("Die Reisewarnung für Kuba wurde aufgehoben.", 1),
        ("Schwangeren wird von Reisen nach Kuba abgeraten.", 1),
        ("Von Reisen nach Kuba wird Schwangeren dringend abgeraten.", 1),
        ("Von Reisen bei Nacht wird abgeraten.", 1),
        ("Von Überlandreisen mit dem Bus wird abgeraten.", 1),
        ("Vor Reisen nach Kuba sollten Sie Ihren Impfschutz prüfen.", 1),
    ],
)
def test_wordings_of_the_rule(line, level):
    assert ga.read(line, "CUB", LISTED)[0] == level


def test_names_of_a_country():
    assert ga.names("MDA", "Moldau, Republik")[:2] == ("Republik Moldau", "Moldau")
    assert "Vereinigte Staaten" in ga.names("USA", "USA/Vereinigte Staaten")
    korea = ga.names("PRK", LISTED["PRK"])
    assert "Demokratische Volksrepublik Korea" in korea and "Nordkorea" in korea
    # Similar names are different countries.
    line = "Von Reisen nach Guinea-Bissau wird abgeraten."
    assert ga.read(line, "GIN", LISTED)[0] == 1 and ga.read(line, "GNB", LISTED)[0] == 3
    line = "Von Reisen in die Demokratische Republik Kongo wird abgeraten."
    assert ga.read(line, "COG", LISTED)[0] == 1 and ga.read(line, "COD", LISTED)[0] == 3
