# Hemliga tomten 🎅

En enkel webbapp för mobilen som lottar Hemliga tomten och skickar resultatet med sms.

1. **Grupp**: välj ett gruppnamn, t.ex. "Julen 2026".
2. **Deltagare**: skriv in namn och telefonnummer, eller välj från kontakterna (Chrome på Android).
3. **Undantag**: vem som inte ska kunna få vem. Appen säger ifrån om undantagen gör lottningen omöjlig.
4. **Maxpris**, och om man måste skriva ett rim på paketet.
5. **Meddelande**: förhandsvisa och redigera sms-texten.
6. **Skicka**: lotta och skicka. Varje sms öppnas färdigskrivet i Meddelanden.

Sms:et innehåller inte namnet, bara en personlig länk till `v.html`. Mottagaren trycker på ett paket för att se namnet. Därför syns ingen lottning i dina skickade sms. Länkens innehåll är kodat (inte säkert krypterat). I appen kan du vid behov visa vem en person, eller alla, har fått.

Allt sparas lokalt i mobilens webbläsare. Ingen server behövs.

## Publicera med GitHub Pages

Settings → Pages → *Deploy from a branch* → välj gren och mappen `/ (root)`.
Öppna sedan adressen i Chrome på mobilen och välj *Lägg till på startskärmen*.

## Tester

```
node tests/draw.test.js
```
