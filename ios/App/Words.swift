// The few words the app says itself. The language comes from the site.
import Foundation

enum Words {
    static var language = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
    static func of(_ text: String) -> String { (language == "uz" ? uz[text] : language == "ru" ? ru[text] : nil) ?? text }

    static let uz: [String: String] = [
        "Try again": "Qayta urinish", "No connection. Check the internet and try again.": "Aloqa yoʻq. Internetni tekshirib, qayta urinib koʻring.",
        "Close": "Yopish", "Done": "Tayyor", "Scan again": "Qaytadan", "Use this room": "Shu xonani olish", 
        "Getting the room ready…": "Xona tayyorlanmoqda…", "Photos: %d": "Suratlar: %d", "Turn on the lights and open the inner doors.": "Chiroqni yoqing, eshiklarni oching.",
        "Hold the phone upright and walk slowly.": "Telefonni tik ushlab, sekin yuring.", "Look at every wall, then at the furniture from several sides.": "Har bir devorga, keyin mebelga bir necha tomondan qarang.", "The photos are taken by themselves.": "Suratlar oʻzi olinadi.",
        "Start": "Boshlash", "Scan the room": "Xonani skanerlash", 
        "The camera is needed": "Kamera kerak", "Allow the camera for 3drieltor in Settings.": "Sozlamalarda 3drieltor uchun kameraga ruxsat bering.", "Open Settings": "Sozlamalarni ochish",
        "The phone is too hot. Let it cool down for a few minutes.": "Telefon qizib ketdi. Bir necha daqiqa sovisin.", "The room is too large for one scan. Scan it in parts.": "Xona bitta skaner uchun katta. Boʻlib skanerlang.", "The scan did not work out. Try again, a little slower.": "Skaner chiqmadi. Sekinroq qilib, qayta urinib koʻring.",
        "The room is not closed yet: show the phone every wall.": "Xona hali yopilmadi: telefonga hamma devorni koʻrsating.", "Not enough photos yet. Walk around the room once.": "Suratlar yetarli emas. Xonani bir aylanib chiqing.",
    ]
    static let ru: [String: String] = [
        "Try again": "Повторить", "No connection. Check the internet and try again.": "Нет связи. Проверьте интернет и попробуйте ещё раз.",
        "Close": "Закрыть", "Done": "Готово", "Scan again": "Заново", "Use this room": "Взять эту комнату", 
        "Getting the room ready…": "Готовим комнату…", "Photos: %d": "Фото: %d", "Turn on the lights and open the inner doors.": "Включите свет и откройте двери.",
        "Hold the phone upright and walk slowly.": "Держите телефон вертикально и идите медленно.", "Look at every wall, then at the furniture from several sides.": "Покажите каждую стену, потом мебель с разных сторон.", "The photos are taken by themselves.": "Снимки делаются сами.",
        "Start": "Начать", "Scan the room": "Сканировать комнату", 
        "The camera is needed": "Нужна камера", "Allow the camera for 3drieltor in Settings.": "Разрешите камеру для 3drieltor в Настройках.", "Open Settings": "Открыть Настройки",
        "The phone is too hot. Let it cool down for a few minutes.": "Телефон перегрелся. Дайте ему остыть несколько минут.", "The room is too large for one scan. Scan it in parts.": "Комната слишком большая для одного скана. Сканируйте по частям.", "The scan did not work out. Try again, a little slower.": "Скан не получился. Попробуйте ещё раз, помедленнее.",
        "The room is not closed yet: show the phone every wall.": "Комната ещё не замкнута: покажите телефону все стены.", "Not enough photos yet. Walk around the room once.": "Пока мало снимков. Обойдите комнату один раз.",
    ]
}
