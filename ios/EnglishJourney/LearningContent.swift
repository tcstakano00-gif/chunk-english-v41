import Foundation

struct LearningContent: Decodable {
    struct Chunk: Decodable, Identifiable {
        let id: Int
        let en: String
        let ja: String
    }

    let version: String
    let chunks: [Chunk]
    let contractions: [String: String]

    static func load() throws -> LearningContent {
        guard let url = Bundle.main.url(forResource: "LearningContent", withExtension: "json") else {
            throw CocoaError(.fileNoSuchFile)
        }
        return try JSONDecoder().decode(Self.self, from: Data(contentsOf: url))
    }

    func words(_ text: String) -> [String] {
        let normalized = text.precomposedStringWithCompatibilityMapping.lowercased()
            .replacingOccurrences(of: "[’‘]", with: "'", options: .regularExpression)
            .replacingOccurrences(of: "[^a-z0-9' ]", with: " ", options: .regularExpression)
        return normalized.split(separator: " ").flatMap { word in
            (contractions[String(word)] ?? String(word)).split(separator: " ").map(String.init)
        }
    }

    func score(target: String, heard: String) -> Int {
        let a = words(target), b = words(heard)
        if a.isEmpty || b.isEmpty { return 0 }
        if a == b { return 100 }
        var previous = Array(repeating: 0, count: b.count + 1)
        for word in a {
            var next = Array(repeating: 0, count: b.count + 1)
            for (index, other) in b.enumerated() {
                let j = index + 1
                next[j] = word == other ? previous[j - 1] + 1 : max(previous[j], next[j - 1])
            }
            previous = next
        }
        let negatives: Set<String> = ["not", "never", "no"]
        let cap = a.filter(negatives.contains) == b.filter(negatives.contains) ? 99 : 69
        return min(cap, Int((200.0 * Double(previous[b.count]) / Double(a.count + b.count)).rounded()))
    }
}
