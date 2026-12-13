import { defineSource } from "../utils/source";
import { fetchSecurityRssItems } from "../utils/security-rss-source";

export default defineSource({ "4hou": () => fetchSecurityRssItems("4hou") });
