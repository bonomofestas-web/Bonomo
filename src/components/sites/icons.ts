import { Award, Calendar, Camera, Check, Clock, Gift, Heart, Home, Mail, MapPin, Music, Phone, ShieldCheck, Sparkles, Star, Users, Utensils, Zap } from 'lucide-react';

export const SITE_ICONS: Record<string, typeof Star> = {
  check: Check, star: Star, heart: Heart, calendar: Calendar, clock: Clock, users: Users, gift: Gift, music: Music, food: Utensils,
  camera: Camera, pin: MapPin, phone: Phone, mail: Mail, shield: ShieldCheck, award: Award, spark: Sparkles, bolt: Zap, home: Home,
};
