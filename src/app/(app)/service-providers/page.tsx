

'use client';
import { friendlyError } from '@/lib/friendly-error';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { getServiceProviders } from './actions';
import type { ServiceProvider } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Globe, Phone, Building, LocateFixed } from 'lucide-react';
import { getDistanceFromLatLonInKm } from '@/lib/geo-utils';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { FormItem } from '@/components/ui/form';
import { StarRating } from '@/components/star-rating';
import { RequestServiceDialog } from '@/components/request-service-dialog';
import { Checkbox } from '@/components/ui/checkbox';

interface ServiceProviderWithDistance extends ServiceProvider {
  distance?: number;
}

function ServiceProviderCard({ provider }: { provider: ServiceProviderWithDistance }) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-start gap-4">
        {provider.logoUrl ? (
          <div className="relative h-[50px] w-[50px] rounded-md overflow-hidden flex-shrink-0">
            <Image
              src={provider.logoUrl}
              alt={`${provider.shopName || provider.name} logo`}
              fill
              style={{ objectFit: 'contain' }}
            />
          </div>
        ) : (
          <div className="flex items-center justify-center h-[50px] w-[50px] bg-muted rounded-md flex-shrink-0">
            <Building className="h-6 w-6 text-muted-foreground" />
          </div>
        )}
        <div className="flex-grow">
          <CardTitle className="font-headline text-lg">{provider.shopName || provider.name}</CardTitle>
          <CardDescription>
            {provider.address}, {provider.city}
            {provider.distance !== undefined && (
              <span className="block font-semibold text-primary">{provider.distance.toFixed(1)} km away</span>
            )}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 flex-grow">
        <div className="flex flex-wrap gap-2">
          {provider.availability && <Badge variant="outline">{provider.availability}</Badge>}
          {provider.dropOff && <Badge variant="outline">Drop-off Service</Badge>}
          {provider.valetService && <Badge variant="outline">Valet Service</Badge>}
        </div>
        <div className="flex items-center gap-2">
          {provider.ratingCount && provider.ratingCount > 0 && provider.averageRating ? (
            <>
              <StarRating rating={provider.averageRating} />
              <span className="text-xs text-muted-foreground">({provider.ratingCount} reviews)</span>
            </>
          ) : (
            <p className="text-sm text-muted-foreground italic">Not rated yet, be the first!</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {Array.isArray(provider.services) ? provider.services.map(service => (
            <Badge key={service} variant="secondary">
              {service.replace('-', ' ')}
            </Badge>
          )) : null}
        </div>
      </CardContent>
      <CardFooter className="mt-auto flex flex-col items-stretch gap-2">
        <RequestServiceDialog provider={provider} />
        <div className="flex items-center gap-4 text-sm">
          {provider.website && (
            <Button variant="ghost" size="sm" asChild>
              <a href={provider.website} target="_blank" rel="noopener noreferrer">
                <Globe className="mr-2 h-4 w-4" />
                Website
              </a>
            </Button>
          )}
          {provider.phone && (
            <Button variant="ghost" size="sm" asChild>
              <a href={`tel:${provider.phone}`}>
                <Phone className="mr-2 h-4 w-4" />
                {provider.phone}
              </a>
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
  );
}

const distanceFilters = [
  { value: '10', label: '10 km' },
  { value: '25', label: '25 km' },
  { value: '50', label: '50 km' },
  { value: 'all', label: 'All' },
];


export default function ServiceProvidersPage() {
  const searchParams = useSearchParams();
  const [allProviders, setAllProviders] = useState<ServiceProvider[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [selectedDistance, setSelectedDistance] = useState('all');
  
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const { toast } = useToast();
  
  const loadProviders = useCallback(async () => {
    setIsLoading(true);
    try {
      const fetchedProviders = await getServiceProviders();
      setAllProviders(fetchedProviders);
    } catch (error: any) {
      toast({ variant: 'destructive', title: "Couldn't load shops", description: friendlyError(error, 'Please refresh the page and try again.'), errorDetail: error });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);
  
  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  useEffect(() => {
    const serviceFromUrl = searchParams.get('service');
    if (serviceFromUrl) {
      setSelectedServices(prev => {
        if (prev.includes(serviceFromUrl)) return prev;
        return [...prev, serviceFromUrl]
      });
    }
  }, [searchParams]);

  const handleSetUserLocation = () => {
    if (!navigator.geolocation) {
      toast({ title: 'Location not available', description: "Your browser can't share your location." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setUserLocation({ lat: latitude, lon: longitude });
      },
      () => {
        toast({ title: "Couldn't get your location", description: 'Check that location is allowed for this site in your browser settings.' });
      }
    );
  };
  
  const handleServiceChange = (serviceId: string, checked: boolean | 'indeterminate') => {
      if (checked) {
          setSelectedServices(prev => [...prev, serviceId]);
      } else {
          setSelectedServices(prev => prev.filter(s => s !== serviceId));
      }
  }

  const filteredProviders = useMemo(() => {
    let providers: ServiceProviderWithDistance[] = allProviders;

    if (userLocation) {
        providers = providers.map(p => {
             if (p.lat && p.lng) {
                const distance = getDistanceFromLatLonInKm(userLocation.lat, userLocation.lon, p.lat, p.lng);
                return { ...p, distance };
            }
            return p;
        }).sort((a,b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
    }
    
    if (selectedDistance !== 'all' && userLocation) {
        const maxDistance = Number(selectedDistance);
        providers = providers.filter(p => p.distance !== undefined && p.distance <= maxDistance);
    }
    
    if (selectedServices.length > 0) {
        providers = providers.filter(p => Array.isArray(p.services) && selectedServices.some(s => p.services.includes(s as any)));
    }

    return providers;
  }, [allProviders, userLocation, selectedDistance, selectedServices]);

  const availableServices = useMemo(() => {
      const services = new Set<string>();
      allProviders.forEach(p => {
        if (Array.isArray(p.services)) {
          p.services.forEach(s => services.add(s as string));
        }
      });
      return Array.from(services);
  }, [allProviders]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight font-headline">Service Providers</h1>
        <p className="text-muted-foreground">
            Find trusted partners for bike fitting, repairs, and more.
        </p>
      </div>

       <Card>
        <CardHeader>
          <CardTitle>Filter Results</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6">
           <div className="space-y-2">
                <Label>Services</Label>
                <div className="flex flex-wrap items-center gap-4">
                    {availableServices.map(service => (
                       <FormItem key={service} className="flex items-center space-x-2 space-y-0">
                          <Checkbox 
                            id={service} 
                            checked={selectedServices.includes(service)}
                            onCheckedChange={(checked) => handleServiceChange(service, checked)}
                          />
                          <Label htmlFor={service} className="font-normal capitalize">{service.replace('-', ' ')}</Label>
                        </FormItem>
                    ))}
                </div>
            </div>
            <div className="space-y-2">
                <Label>Distance</Label>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <Button onClick={handleSetUserLocation} disabled={!!userLocation} size="sm">
                        <LocateFixed className="mr-2 h-4 w-4" />
                        {userLocation ? 'Location Set!' : 'Use My Location'}
                    </Button>
                    {userLocation && (
                        <RadioGroup
                        value={selectedDistance}
                        onValueChange={setSelectedDistance}
                        className="flex flex-wrap items-center gap-4"
                        >
                        {distanceFilters.map(({ value, label }) => (
                            <FormItem key={value} className="flex items-center space-x-2 space-y-0">
                            <RadioGroupItem value={value} id={`r-${value}`} />
                            <Label htmlFor={`r-${value}`}>{label}</Label>
                            </FormItem>
                        ))}
                        </RadioGroup>
                    )}
                </div>
            </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      ) : filteredProviders.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredProviders.map(provider => (
            <ServiceProviderCard key={provider.id} provider={provider} />
          ))}
        </div>
      ) : (
          <div className="text-center py-16 border-2 border-dashed rounded-lg">
            <h3 className="text-xl font-semibold">No Service Providers Found</h3>
            <p className="text-muted-foreground">Try adjusting your filters or check back later.</p>
          </div>
      )}
    </div>
  );
}
