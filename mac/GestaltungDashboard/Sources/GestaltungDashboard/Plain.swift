import Foundation

/// Turns the technical text of a failure into plain words: what happened, and
/// what the owner should do about it. The raw text stays available under
/// "Technical details" on the Problems page.
enum Plain {
    struct Reading: Hashable, Sendable {
        let why: String
        let todo: String
        /// True when trying again cannot help: the site itself needs a fix.
        let isBug: Bool
    }

    /// `[pick] use only part ids …` → "choosing parts"; otherwise the feature.
    static func stepName(error: String?, feature: String) -> String {
        let tags = ["pick": "choosing parts", "mech": "mechanical design", "spec": "the specification",
                    "vision": "reading the photo", "enclosure": "the case design", "product": "the product summary",
                    "firmware": "the code"]
        if let e = error, e.hasPrefix("["), let end = e.firstIndex(of: "]") {
            let tag = String(e[e.index(after: e.startIndex)..<end])
            if let name = tags[tag] { return name }
        }
        let features = ["netlist": "the wiring", "cad": "the case design", "electronics": "the electronics",
                        "analyse": "the first analysis", "studio": "a Studio step"]
        return features[feature] ?? feature
    }

    static func read(error: String?, outcome: String, feature: String) -> Reading {
        let e = (error ?? "").lowercased()
        let retry = "The client can press try again. If the same idea keeps failing, tell Claude."
        if e.contains("503") || e.contains("unavailable") || outcome == "fallback" {
            return Reading(why: "The AI service was busy at that moment.",
                           todo: "Nothing is wrong on your side. If the client is still waiting, ask them to try again.",
                           isBug: false)
        }
        if e.contains("http 400") {
            return Reading(why: "The AI service refused the request. Trying again gives the same result.",
                           todo: "This is a fault in the site, not the client's mistake. Ask Claude to fix it.",
                           isBug: true)
        }
        if e.contains("part ids from the library") {
            return Reading(why: "The AI chose parts that are not in your parts library.",
                           todo: "Read what the client asked for. If a part they need is missing from the library, add it. Then contact the client.",
                           isBug: false)
        }
        if e.contains("two nets") || e.contains("power_out") || e.contains("has no pin") {
            return Reading(why: "The AI drew wiring that did not pass the wiring check.", todo: retry, isBug: false)
        }
        if e.contains("no geometry") {
            return Reading(why: "The AI made an empty case design.", todo: retry, isBug: false)
        }
        if e.contains("json") || e.contains("invalid input") || outcome == "invalid" {
            return Reading(why: "The AI gave an answer the site could not read.", todo: retry, isBug: false)
        }
        return Reading(why: "The AI step failed.", todo: retry, isBug: false)
    }

    /// A line from the tunnel or site log, in plain words.
    static func readLog(_ line: String, logName: String, duringRestart: Bool) -> (title: String, why: String, todo: String, serious: Bool) {
        let s = line.lowercased()
        if duringRestart {
            return ("The site restarted for a few seconds",
                    "An update or the health check restarted the site. A page that was loading at that moment was cut off.",
                    "Nothing. This is normal. Press Mark as OK.", false)
        }
        if logName == "Tunnel" {
            if s.contains("unable to reach the origin") {
                return ("A visitor's page did not load",
                        "The link to Cloudflare was up, but the site on this Mac did not answer.",
                        "Look at \"Health check failures\" above. If it is 0, the site recovered by itself. If this repeats, tell Claude.", true)
            }
            if s.contains("cloudflare edge") || s.contains("tls handshake") {
                return ("This Mac could not reach Cloudflare",
                        "The internet link between this Mac and Cloudflare dropped. Visitors could not open the site while it was down.",
                        "Look at \"Health check failures\" above. If it is 0, the link is back. If it happens every day, check the internet line.", true)
            }
            return ("The tunnel wrote a warning",
                    "The link between this Mac and Cloudflare logged something unusual.",
                    "If \"Health check failures\" is 0, ignore it. If it repeats, send the technical details to Claude.", false)
        }
        return ("The website wrote an error",
                "The site's own error log has a new line since it last started.",
                "Send the technical details to Claude if you see it more than once.", true)
    }
}
