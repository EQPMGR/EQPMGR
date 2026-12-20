

'use client';
import { CatalogBikeMatches } from '@/components/catalog-bike-matches';
import { friendlyError } from '@/lib/friendly-error';
import { showSignInToast } from '@/components/sign-in-toast';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useFieldArray } from 'react-hook-form';
import { z } from 'zod';
import { useState, useEffect, useCallback } from 'react';
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getDb } from '@/backend';
import { useAuth } from '@/hooks/use-auth';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { useToast } from '@/hooks/use-toast';
import { BIKE_TYPES, DROP_BAR_BIKE_TYPES, BASE_COMPONENTS } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { isAllowedAdminEmail } from '@/lib/admin-access';
import type { ExtractBikeDetailsOutput } from '@/lib/ai-types';

const componentSchema = z.object({
  id: z.string().optional(), // Used to track fields in the array
  name: z.string().min(1, 'Component name is required.'),
  brand: z.string().optional(),
  series: z.string().optional(),
  model: z.string().optional(),
  size: z.string().optional(),
  system: z.string().min(1, 'System is required.'),
  chainring1: z.string().optional(),
  chainring2: z.string().optional(),
  chainring3: z.string().optional(),
  links: z.string().optional(),
  tensioner: z.string().optional(),
  pads: z.string().optional(),
  power: z.string().optional(),
  capacity: z.string().optional(),
});

const addBikeModelSchema = z.object({
  type: z.string().min(1, 'Please select a bike type.'),
  brand: z.string().min(1, { message: 'Brand is required.' }),
  model: z.string().min(1, { message: 'Model is required.' }),
  modelYear: z.coerce.number().min(1980, 'Year must be after 1980.').max(new Date().getFullYear() + 1, 'Year cannot be in the future.'),
  isEbike: z.boolean().default(false),
  components: z.array(componentSchema),
  frontMech: z.enum(['1x', '2x', '3x']).optional(),
  rearMech: z.enum(['7', '8', '9', '10', '11', '12', '13']).optional(),
  wheelsetSetup: z.enum(['tubes', 'tubeless']).default('tubes'),
});

export type AddBikeModelFormValues = z.infer<typeof addBikeModelSchema> & {
  importFeedback?: {
    rawText?: string;
    parsedOutput?: ExtractBikeDetailsOutput;
    source?: string;
  };
};

// Which parts each section of the form shows, for the "3 of 4 filled" counts.
const SECTION_PARTS: Record<string, string[]> = {
    Frameset: ['Frame', 'Fork', 'Rear Shock', 'Headset'],
    Drivetrain: ['Crankset', 'Bottom Bracket', 'Front Derailleur', 'Rear Derailleur', 'Cassette', 'Front Shifter', 'Rear Shifter', 'Chain'],
    Brakes: ['Brake Levers', 'Front Brake', 'Rear Brake', 'Front Rotor', 'Rear Rotor'],
    Wheelset: ['Front Hub', 'Rear Hub', 'Front Rim', 'Rear Rim', 'Front Tire', 'Rear Tire', 'Front Skewer', 'Rear Skewer', 'Valves'],
    Cockpit: ['Handlebar', 'Stem', 'Aero Bars', 'Seatpost', 'Saddle', 'Grips', 'Seatpost Clamp'],
    'E-Bike': ['Motor', 'Battery', 'Charger', 'Display'],
};

/** Below this many filled-in parts, ask "save anyway?" (matches the incomplete-bike notice). */
const FEW_PARTS = 8;

function isFilled(c: { brand?: string; series?: string; model?: string } | undefined) {
    return !!c && [c.brand, c.series, c.model].some((v) => typeof v === 'string' && v.trim() !== '');
}

async function getAvailableBrands(): Promise<string[]> {
    try {
        const database = await getDb();
        const querySnapshot = await database.getDocs("bikeModels",
          { type: 'orderBy', field: 'brand', direction: 'asc' },
          { type: 'limit', value: 1000 }
        );
        const brands = new Set<string>();
        querySnapshot.docs.forEach((doc) => {
            const data = doc.data;
            if (data.brand) {
                brands.add(data.brand);
            }
        });
        return Array.from(brands).sort();
    } catch (error) {
        console.error("Client-side: Error fetching brands", error);
        throw new Error("Could not fetch bike brands from the server. This might be a database permission issue.");
    }
}

function AddBikeModelFormComponent() {
    const { toast } = useToast();
    const { user } = useAuth();
    const router = useRouter();
    // Set when the rider tried to save with very few parts filled in.
    const [confirmFewParts, setConfirmFewParts] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [brandPopoverOpen, setBrandPopoverOpen] = useState(false);
    const [availableBrands, setAvailableBrands] = useState<string[]>([]);
    const isAdmin = isAllowedAdminEmail(user?.email);
    // Admins building the catalog (Admin -> Build catalog bikes) don't want each bike in their garage.
    const [catalogOnly, setCatalogOnly] = useState(false);
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('catalog') === '1') setCatalogOnly(true);
    }, []);
    const [importFeedback, setImportFeedback] = useState<AddBikeModelFormValues['importFeedback'] | null>(null);

    const form = useForm<AddBikeModelFormValues>({
        resolver: zodResolver(addBikeModelSchema),
        mode: 'onChange',
        defaultValues: {
            type: '',
            brand: '',
            model: '',
            modelYear: new Date().getFullYear(),
            isEbike: false,
            components: BASE_COMPONENTS,
            wheelsetSetup: 'tubes',
        },
    });

    const hasFormErrors = Object.keys(form.formState.errors).length > 0;
    const showValidationMessage = hasFormErrors && (form.formState.isSubmitted || form.formState.isDirty);
    
    useEffect(() => {
      try {
        const storedData = sessionStorage.getItem('importedBikeData');
        if (storedData) {
          const fullImportedData: { rawText: string; aiOutput: ExtractBikeDetailsOutput } = JSON.parse(storedData);
          const importedData = fullImportedData.aiOutput;
          
          if (importedData.brand) form.setValue('brand', importedData.brand);
          if (importedData.model) form.setValue('model', importedData.model);
          if (importedData.modelYear) form.setValue('modelYear', importedData.modelYear);
          const importedAny = importedData as any;
          if (importedAny.type && (BIKE_TYPES as readonly string[]).includes(importedAny.type)) form.setValue('type', importedAny.type, { shouldValidate: true });
          if (typeof importedAny.isEbike === 'boolean') form.setValue('isEbike', importedAny.isEbike);
          setImportFeedback({
            rawText: fullImportedData.rawText,
            parsedOutput: importedData,
            source: 'import-text',
          });
          
          // Create a mutable copy of base components to update
          const updatedComponents = [...BASE_COMPONENTS.map(c => ({ ...c }))] as any[];

          // --- Improved Mapping Logic ---
          const componentMap = new Map(updatedComponents.map((comp, index) => [comp.name.toLowerCase(), index]));

          importedData.components.forEach(importedComp => {
              const importedCompAny = importedComp as any;
              const normalizedImportedComp = {
                ...importedCompAny,
                chainring1: importedCompAny.chainring1 || importedCompAny['chainring 1'] || importedCompAny['chainring-1'] || importedCompAny['Chainring 1'] || importedCompAny['Chainring-1'] || importedCompAny['chainring1'],
                chainring2: importedCompAny.chainring2 || importedCompAny['chainring 2'] || importedCompAny['chainring-2'] || importedCompAny['Chainring 2'] || importedCompAny['Chainring-2'] || importedCompAny['chainring2'],
                chainring3: importedCompAny.chainring3 || importedCompAny['chainring 3'] || importedCompAny['chainring-3'] || importedCompAny['Chainring 3'] || importedCompAny['Chainring-3'] || importedCompAny['chainring3'],
              };
              const cleanedName = normalizedImportedComp.name.toLowerCase().trim();
              
              const componentToUpdate = {
                  brand: normalizedImportedComp.brand || '',
                  series: normalizedImportedComp.series || '',
                  model: normalizedImportedComp.model || '',
                  size: normalizedImportedComp.size || '',
                  chainring1: normalizedImportedComp.chainring1 || '',
                  chainring2: normalizedImportedComp.chainring2 || '',
                  chainring3: normalizedImportedComp.chainring3 || '',
              };
              
              // Handle dual components like Wheels, Brakes, Tires etc.
              const dualComponentMap: { [key: string]: string[] } = {
                  'shift-/ brake lever': ['Front Shifter', 'Rear Shifter'],
                  'brake lever': ['Brake Levers'],
                  'shifter': ['Front Shifter', 'Rear Shifter'],
                  'brake caliper': ['Front Brake', 'Rear Brake'],
                  'brake rotor': ['Front Rotor', 'Rear Rotor'],
                  'brake': ['Front Brake', 'Rear Brake'],
                  'wheel': ['Front Wheel', 'Rear Wheel'],
                  'tire': ['Front Tire', 'Rear Tire'],
                  'rim': ['Front Rim', 'Rear Rim'],
                  'hub': ['Front Hub', 'Rear Hub'],
                  'skewer': ['Front Skewer', 'Rear Skewer'],
              };

              let wasMapped = false;
              const sideMatch = cleanedName.match(/\b(front|rear)\b/i);
              for (const key in dualComponentMap) {
                  if (cleanedName.includes(key)) {
                      dualComponentMap[key].forEach(targetName => {
                          const index = componentMap.get(targetName.toLowerCase());
                          if (index === undefined) return;

                          if (sideMatch) {
                              if (/\b(front|rear)\b/i.test(targetName)) {
                                  if (targetName.toLowerCase().startsWith(sideMatch[1].toLowerCase())) {
                                      Object.assign(updatedComponents[index], componentToUpdate);
                                  }
                              } else {
                                  Object.assign(updatedComponents[index], componentToUpdate);
                              }
                          } else {
                              Object.assign(updatedComponents[index], componentToUpdate);
                          }
                      });
                      wasMapped = true;
                      break;
                  }
              }

              if (!wasMapped) {
                  const index = componentMap.get(cleanedName);
                  if (index !== undefined) {
                      Object.assign(updatedComponents[index], componentToUpdate);
                  } else {
                      // If it's still not found, push it as a new component
                      updatedComponents.push({ ...importedCompAny, id: crypto.randomUUID() });
                  }
              }
          });
          
          // Set chainring counts based on extracted data
          const crankset = updatedComponents.find(c => c.name === 'Crankset');
          if (crankset) {
              if(crankset.chainring3) form.setValue('frontMech', '3x');
              else if (crankset.chainring2) form.setValue('frontMech', '2x');
              else if (crankset.chainring1) form.setValue('frontMech', '1x');
          }

          form.setValue('components', updatedComponents);
          
          toast({
              title: "Data Imported!",
              description: "The bike details have been populated from the import page."
          });
          sessionStorage.removeItem('importedBikeData');
        }
      } catch (error) {
          console.error("Failed to parse imported data:", error);
          toast({
              variant: 'destructive',
              title: "Import Error",
              description: "There was an issue loading the imported data into the form."
          });
      }
    }, [form, toast]);


    const { fields } = useFieldArray({
      control: form.control,
      name: "components"
    });

    const isEbike = form.watch('isEbike');
    const frontMechType = form.watch('frontMech');
    const wheelsetSetup = form.watch('wheelsetSetup');
    const bikeType = form.watch('type');
    const [watchedBrand, watchedModel, watchedYear] = form.watch(['brand', 'model', 'modelYear']);
    
    const showIntegratedBrakeLevers = DROP_BAR_BIKE_TYPES.includes(bikeType as any) && bikeType !== 'TT/Triathlon';

    const fetchBrands = useCallback(async () => {
        try {
            const brands = await getAvailableBrands();
            setAvailableBrands(brands);
        } catch (error) {
            console.error("Error fetching brands: ", error);
            toast({ variant: 'destructive', title: "Couldn't load brands", description: friendlyError(error, 'Please refresh the page and try again.'), errorDetail: error });
        }
    }, [toast]);

    useEffect(() => {
      fetchBrands();
    }, [fetchBrands]);

    const getComponentIndex = (name: string) => fields.findIndex(f => f.name === name);

    const watchedComponents = form.watch('components') || [];
    const sectionCount = (section: string) => {
        const names = SECTION_PARTS[section];
        const filled = names.filter((n) => isFilled(watchedComponents.find((c) => c.name === n))).length;
        return <span className="ml-2 text-sm font-normal text-muted-foreground">{filled} of {names.length} filled in</span>;
    };
    const totalFilled = new Set(watchedComponents.filter(isFilled).map((c) => c.name)).size;

    async function onSubmit(values: AddBikeModelFormValues) {
        if (!user) {
            showSignInToast();
            return;
        }
        const filledCount = new Set(values.components.filter(isFilled).map((c) => c.name)).size;
        if (filledCount < FEW_PARTS && !confirmFewParts) {
            setConfirmFewParts(true);
            return;
        }
        setIsSubmitting(true);
        try {
            const idToken = await user.getIdToken(true);
            const payload = importFeedback ? { ...values, importFeedback } : values;
            const response = await fetch('/api/bike-models', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ ...payload, catalogOnly: isAdmin && catalogOnly }),
            });

            const result = await response.json();

            if (result.success) {
                toast({
                    title: 'Bike saved',
                    description: result.message,
                });
                setConfirmFewParts(false);
                if (result.equipmentId) {
                    // Take the rider straight to their new bike.
                    router.push(`/equipment/${result.equipmentId}`);
                } else {
                    form.reset();
                }
            } else if (result.existingBike) {
                // Not a failure: the bike is already in the catalog. The box under the model name offers to add it.
                toast({ title: 'Already in the catalog', description: result.message });
                window.scrollTo({ top: 0, behavior: 'smooth' });
            } else {
                toast({ variant: 'destructive', title: 'Save failed', description: friendlyError(result.message, 'Couldn\'t save the bike model. Please try again.'), errorDetail: result.message });
            }

        } catch (error: any) {
            console.error("Failed to save bike model:", error);
            toast({ variant: 'destructive', title: 'Save failed', description: friendlyError(error, 'Couldn\'t save the bike model. Please try again.'), errorDetail: error });
        } finally {
            setIsSubmitting(false);
        }
    }
    
    const renderChainringInputs = (cranksetIndex: number) => {
        if (!frontMechType || cranksetIndex === -1) return null;
        
        const numRings = parseInt(frontMechType.charAt(0));
        
        return (
            <div className="contents">
                {Array.from({ length: numRings }, (_, i) => i + 1).map(ringNum => (
                    <FormField
                        key={`chainring${ringNum}`}
                        control={form.control}
                        name={`components.${cranksetIndex}.chainring${ringNum}` as any}
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Ring {ringNum} (Teeth)</FormLabel>
                                <FormControl><Input placeholder="e.g., 50" {...field} value={field.value ?? ''} /></FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                ))}
            </div>
        );
    };

    const renderComponentFields = (name: string, fieldsToRender: ('brand' | 'series' | 'model' | 'size' | 'pads' | 'links' | 'tensioner' | 'power' | 'capacity')[]) => {
        const index = getComponentIndex(name);
        if (index === -1) return null;

        return (
            <Card>
                <CardHeader><CardTitle className="text-lg">{name}</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                    {fieldsToRender.map(fieldName => {
                        const label = name === 'Cassette' && fieldName === 'size'
                            ? 'Speeds'
                            : fieldName.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());

                        return (
                            <FormField
                                key={`${name}-${fieldName}`}
                                control={form.control}
                                name={`components.${index}.${fieldName}` as any}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{label}</FormLabel>
                                        <FormControl><Input placeholder={label === 'Speeds' ? 'e.g. 12 (put the range, like 10-51T, in Model)' : `Enter ${label.toLowerCase()}`} {...field} value={field.value || ''} /></FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        );
                    })}
                </CardContent>
            </Card>
        );
    }
    
    return (
        <Card className="max-w-6xl mx-auto">
            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)}>
                    <CardHeader>
                        <CardTitle>{catalogOnly ? 'Add a catalog bike' : 'Add your bike'}</CardTitle>
                        <CardDescription>
                            Fill in the bike&apos;s details, then open each section below (Frameset, Drivetrain, Brakes…) and fill in as many parts as you can.
                            We track wear only on parts you add, so the more you fill in, the better your maintenance reminders.
                            {!catalogOnly && !importFeedback && <> Have a link to the maker&apos;s page, or its spec list? <Link href="/import-text" className="underline">Paste it instead</Link> and we&apos;ll fill in the parts for you.</>}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <div className="p-4 border rounded-lg space-y-6">
                            <h3 className="text-lg font-semibold">Primary Bike Details</h3>
                             <FormField control={form.control} name="type" render={({ field }) => (<FormItem><FormLabel>Bike Type</FormLabel><Select onValueChange={(value) => { if (value) field.onChange(value); /* Radix Select can fire "" while mounting, which wiped the imported type */ }} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select a bike type" /></SelectTrigger></FormControl><SelectContent>{BIKE_TYPES.map((type) => (<SelectItem key={type} value={type}>{type}</SelectItem>))}</SelectContent></Select><FormMessage /></FormItem>)} />
                             <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <FormField control={form.control} name="brand" render={({ field }) => ( <FormItem className="flex flex-col justify-end"><FormLabel>Brand</FormLabel><Popover open={brandPopoverOpen} onOpenChange={setBrandPopoverOpen}><PopoverTrigger asChild><FormControl><Button variant="outline" role="combobox" className={cn("w-full justify-between",!field.value && "text-muted-foreground")}>{field.value || "Select or create brand"}<ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" /></Button></FormControl></PopoverTrigger><PopoverContent side="bottom" align="start" className="w-[--radix-popover-trigger-width] p-0" avoidCollisions={false}><Command shouldFilter={false}><CommandInput placeholder="Search or create brand..." onValueChange={(value) => form.setValue("brand", value)} value={field.value} /><CommandEmpty>No brand found. You can add a new one.</CommandEmpty><CommandList><CommandGroup>{availableBrands.map((brand) => (<CommandItem value={brand} key={brand} onSelect={() => {form.setValue("brand", brand); setBrandPopoverOpen(false);}}><Check className={cn("mr-2 h-4 w-4", brand === field.value ? "opacity-100" : "opacity-0")}/>{brand}</CommandItem>))}</CommandGroup></CommandList></Command></PopoverContent></Popover><FormMessage /></FormItem>)} />
                                <FormField control={form.control} name="model" render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="e.g., Tarmac SL7" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                <FormField control={form.control} name="modelYear" render={({ field }) => (<FormItem><FormLabel>Model Year</FormLabel><FormControl><Input type="number" placeholder="e.g., 2023" {...field} /></FormControl><FormMessage /></FormItem>)} />
                             </div>
                             <CatalogBikeMatches brand={watchedBrand} model={watchedModel} modelYear={watchedYear} catalogMode={catalogOnly} />
                             <FormField control={form.control} name="isEbike" render={({ field }) => (<FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm"><div className="space-y-0.5"><FormLabel>E-Bike</FormLabel><FormDescription>Does this model have a motor and battery?</FormDescription></div><FormControl><Switch checked={field.value} onCheckedChange={field.onChange}/></FormControl></FormItem>)}/>
                        </div>
                        
                        <Accordion type="multiple" className="w-full space-y-4">
                            <AccordionItem value="frameset" className="border rounded-lg px-4">
                                <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>Frameset{sectionCount('Frameset')}</span></AccordionTrigger>
                                <AccordionContent className="space-y-4 pt-4">
                                    {renderComponentFields('Frame', ['brand', 'model'])}
                                    {renderComponentFields('Fork', ['brand', 'model'])}
                                    {renderComponentFields('Rear Shock', ['brand', 'model'])}
                                    {renderComponentFields('Headset', ['brand', 'model'])}
                                </AccordionContent>
                            </AccordionItem>
                            
                            <AccordionItem value="drivetrain" className="border rounded-lg px-4">
                                <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>Drivetrain{sectionCount('Drivetrain')}</span></AccordionTrigger>
                                <AccordionContent className="space-y-6 pt-4">
                                    <Card className="p-4 bg-muted/30"><div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <FormField control={form.control} name="frontMech" render={({ field }) => ( <FormItem className="space-y-3"><FormLabel>Front Mech</FormLabel><FormControl><RadioGroup onValueChange={field.onChange} value={field.value} className="flex space-x-4"><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="1x" /></FormControl><FormLabel className="font-normal">1x</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="2x" /></FormControl><FormLabel className="font-normal">2x</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="3x" /></FormControl><FormLabel className="font-normal">3x</FormLabel></FormItem></RadioGroup></FormControl><FormMessage /></FormItem>)}/>
                                        <FormField control={form.control} name="rearMech" render={({ field }) => (<FormItem className="space-y-3"><FormLabel>Rear Mech</FormLabel><FormControl><RadioGroup onValueChange={field.onChange} value={field.value} className="flex flex-wrap gap-x-4 gap-y-2"><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="7" /></FormControl><FormLabel className="font-normal">7</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="8" /></FormControl><FormLabel className="font-normal">8</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="9" /></FormControl><FormLabel className="font-normal">9</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="10" /></FormControl><FormLabel className="font-normal">10</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="11" /></FormControl><FormLabel className="font-normal">11</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="12" /></FormControl><FormLabel className="font-normal">12</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="13" /></FormControl><FormLabel className="font-normal">13</FormLabel></FormItem></RadioGroup></FormControl><FormMessage /></FormItem>)}/>
                                    </div></Card>
                                    <Card><CardHeader><CardTitle className="text-lg">Crankset</CardTitle></CardHeader><CardContent className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                        <FormField name={`components.${getComponentIndex('Crankset')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., SRAM" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Crankset')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., RED AXS" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Crankset')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        {renderChainringInputs(getComponentIndex('Crankset'))}
                                    </CardContent></Card>
                                    {renderComponentFields('Bottom Bracket', ['brand', 'model'])}
                                    {renderComponentFields('Front Derailleur', ['brand', 'series', 'model'])}
                                    {renderComponentFields('Rear Derailleur', ['brand', 'series', 'model'])}
                                    {renderComponentFields('Cassette', ['brand', 'series', 'model', 'size'])}
                                    <Card><CardHeader><CardTitle className="text-lg">Shifters</CardTitle></CardHeader><CardContent className="space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Front Shifter</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Front Shifter')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., SRAM" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Shifter')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., RED eTap AXS" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Shifter')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Rear Shifter</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Rear Shifter')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., SRAM" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Shifter')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., RED eTap AXS" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Shifter')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent></Card>
                                    {renderComponentFields('Chain', ['brand', 'series', 'model', 'links', 'tensioner'])}
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="brakes" className="border rounded-lg px-4">
                                <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>Brakes{sectionCount('Brakes')}</span></AccordionTrigger>
                                <AccordionContent className="space-y-6 pt-4">
                                    {showIntegratedBrakeLevers && fields[getComponentIndex('Front Shifter')] && (
                                        <Card>
                                            <CardHeader><CardTitle className="text-lg">Brake Levers</CardTitle></CardHeader>
                                            <CardContent>
                                                <p className="text-sm text-muted-foreground">Brake levers are integrated with the shifters for this bike type.</p>
                                                <p className="font-medium mt-1">{fields[getComponentIndex('Front Shifter')].brand} {fields[getComponentIndex('Front Shifter')].series}</p>
                                            </CardContent>
                                        </Card>
                                    )}
                                    {!showIntegratedBrakeLevers && renderComponentFields('Brake Levers', ['brand', 'series', 'model'])}
                                    <Card><CardHeader><CardTitle className="text-lg">Brake System</CardTitle></CardHeader><CardContent className="space-y-6">
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Front Brake</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Front Brake')}.brand`} render={({ field }) => (<FormItem><FormLabel>Caliper Brand</FormLabel><FormControl><Input placeholder="e.g., Shimano" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Brake')}.series`} render={({ field }) => (<FormItem><FormLabel>Caliper Series</FormLabel><FormControl><Input placeholder="e.g., Dura-Ace R9270" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Brake')}.model`} render={({ field }) => (<FormItem><FormLabel>Caliper Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Brake')}.pads`} render={({ field }) => (<FormItem><FormLabel>Brake Pad Model</FormLabel><FormControl><Input placeholder="e.g., L05A-RF" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                                <div className="mt-6">
                                                    <h4 className="font-semibold text-sm mb-2">Rotor</h4>
                                                    <div className="grid grid-cols-1 gap-4">
                                                        <FormField name={`components.${getComponentIndex('Front Rotor')}.model`} render={({ field }) => (<FormItem><FormLabel>Rotor Model</FormLabel><FormControl><Input placeholder="e.g., RT-CL900" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                        <FormField name={`components.${getComponentIndex('Front Rotor')}.size`} render={({ field }) => (<FormItem><FormLabel>Rotor Size</FormLabel><FormControl><Input placeholder="e.g., 160mm" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    </div>
                                                </div>
                                            </div>
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Rear Brake</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Rear Brake')}.brand`} render={({ field }) => (<FormItem><FormLabel>Caliper Brand</FormLabel><FormControl><Input placeholder="e.g., Shimano" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Brake')}.series`} render={({ field }) => (<FormItem><FormLabel>Caliper Series</FormLabel><FormControl><Input placeholder="e.g., Dura-Ace R9270" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Brake')}.model`} render={({ field }) => (<FormItem><FormLabel>Caliper Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Brake')}.pads`} render={({ field }) => (<FormItem><FormLabel>Brake Pad Model</FormLabel><FormControl><Input placeholder="e.g., L05A-RF" {...field} value={field.value ?? ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                                <div className="mt-6">
                                                    <h4 className="font-semibold text-sm mb-2">Rotor</h4>
                                                    <div className="grid grid-cols-1 gap-4">
                                                        <FormField name={`components.${getComponentIndex('Rear Rotor')}.model`} render={({ field }) => (<FormItem><FormLabel>Rotor Model</FormLabel><FormControl><Input placeholder="e.g., RT-CL800" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                        <FormField name={`components.${getComponentIndex('Rear Rotor')}.size`} render={({ field }) => (<FormItem><FormLabel>Rotor Size</FormLabel><FormControl><Input placeholder="e.g., 140mm" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent></Card>
                                </AccordionContent>
                            </AccordionItem>
                            
                            <AccordionItem value="wheelset" className="border rounded-lg px-4">
                                <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>Wheelset{sectionCount('Wheelset')}</span></AccordionTrigger>
                                <AccordionContent className="space-y-6 pt-4">
                                    <Card><CardHeader><CardTitle className="text-lg">Hubs</CardTitle></CardHeader><CardContent className="space-y-4"><h4 className="font-semibold text-sm">Front Hub</h4><div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <FormField name={`components.${getComponentIndex('Front Hub')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., DT Swiss" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Front Hub')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., 240" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Front Hub')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                    </div><h4 className="font-semibold text-sm mt-4">Rear Hub</h4><div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <FormField name={`components.${getComponentIndex('Rear Hub')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., DT Swiss" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Rear Hub')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., 240" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Rear Hub')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                    </div></CardContent></Card>
                                    <Card><CardHeader><CardTitle className="text-lg">Rims</CardTitle></CardHeader><CardContent className="space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Front Rim</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Front Rim')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Zipp" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Rim')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., 404 Firecrest" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Rim')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Rear Rim</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Rear Rim')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Zipp" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Rim')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., 404 Firecrest" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Rim')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent></Card>
                                    <Card><CardHeader><CardTitle className="text-lg">Tires</CardTitle></CardHeader><CardContent className="space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Front Tire</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Front Tire')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Continental" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Tire')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="e.g., Grand Prix 5000" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Front Tire')}.size`} render={({ field }) => (<FormItem><FormLabel>Size</FormLabel><FormControl><Input placeholder="e.g., 700x28c" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                            <div>
                                                <h4 className="font-semibold text-sm mb-2">Rear Tire</h4>
                                                <div className="grid grid-cols-1 gap-4">
                                                    <FormField name={`components.${getComponentIndex('Rear Tire')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Continental" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Tire')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="e.g., Grand Prix 5000 S" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField name={`components.${getComponentIndex('Rear Tire')}.size`} render={({ field }) => (<FormItem><FormLabel>Size</FormLabel><FormControl><Input placeholder="e.g., 700x28c" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent></Card>
                                    <Card><CardHeader><CardTitle className="text-lg">Tire Setup</CardTitle></CardHeader><CardContent className="space-y-4"><FormField control={form.control} name="wheelsetSetup" render={({ field }) => ( <FormItem className="space-y-3"><FormLabel>Setup</FormLabel><FormControl><RadioGroup onValueChange={field.onChange} value={field.value} className="flex space-x-4"><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="tubes" /></FormControl><FormLabel className="font-normal">Tubes</FormLabel></FormItem><FormItem className="flex items-center space-x-2 space-y-0"><FormControl><RadioGroupItem value="tubeless" /></FormControl><FormLabel className="font-normal">Tubeless</FormLabel></FormItem></RadioGroup></FormControl><FormMessage /></FormItem>)}/>
                                        {wheelsetSetup === 'tubeless' && renderComponentFields('Valves', ['brand', 'series', 'model'])}
                                    </CardContent></Card>
                                    <Card><CardHeader><CardTitle className="text-lg">Skewers / Thru-Axles</CardTitle></CardHeader><CardContent className="space-y-4"><h4 className="font-semibold text-sm">Front Skewer/Axle</h4><div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <FormField name={`components.${getComponentIndex('Front Skewer')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Maxle" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Front Skewer')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., Stealth" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Front Skewer')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                    </div><h4 className="font-semibold text-sm mt-4">Rear Skewer/Axle</h4><div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        <FormField name={`components.${getComponentIndex('Rear Skewer')}.brand`} render={({ field }) => (<FormItem><FormLabel>Brand</FormLabel><FormControl><Input placeholder="e.g., Maxle" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Rear Skewer')}.series`} render={({ field }) => (<FormItem><FormLabel>Series</FormLabel><FormControl><Input placeholder="e.g., Stealth" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                        <FormField name={`components.${getComponentIndex('Rear Skewer')}.model`} render={({ field }) => (<FormItem><FormLabel>Model</FormLabel><FormControl><Input placeholder="Optional" {...field} value={field.value || ''} /></FormControl><FormMessage /></FormItem>)} />
                                    </div></CardContent></Card>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="cockpit" className="border rounded-lg px-4">
                                <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>Cockpit{sectionCount('Cockpit')}</span></AccordionTrigger>
                                <AccordionContent className="space-y-4 pt-4">
                                    {renderComponentFields('Handlebar', ['brand', 'model'])}
                                    {renderComponentFields('Stem', ['brand', 'model'])}
                                    {renderComponentFields('Aero Bars', ['brand', 'model'])}
                                    {renderComponentFields('Seatpost', ['brand', 'model', 'size'])}
                                    {renderComponentFields('Saddle', ['brand', 'model'])}
                                    {renderComponentFields('Grips', ['brand', 'model'])}
                                    {renderComponentFields('Seatpost Clamp', ['brand', 'model', 'size'])}
                                </AccordionContent>
                            </AccordionItem>
                            
                            {isEbike && (
                                <AccordionItem value="ebike" className="border rounded-lg px-4">
                                    <AccordionTrigger className="text-lg font-semibold hover:no-underline"><span>E-Bike System{sectionCount('E-Bike')}</span></AccordionTrigger>
                                    <AccordionContent className="space-y-4 pt-4">
                                        {renderComponentFields('Motor', ['brand', 'model', 'power'])}
                                        {renderComponentFields('Battery', ['brand', 'model', 'capacity'])}
                                        {renderComponentFields('Charger', ['brand', 'model'])}
                                        {renderComponentFields('Display', ['brand', 'model'])}
                                    </AccordionContent>
                                </AccordionItem>
                            )}
                        </Accordion>
                    </CardContent>
                    <CardFooter className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            {confirmFewParts && totalFilled < FEW_PARTS && (
                                <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                                    <p className="font-medium">Only {totalFilled} {totalFilled === 1 ? 'part' : 'parts'} filled in</p>
                                    <p className="text-muted-foreground">Most bikes have 20 or more. Open the sections above to add more, or press Save again to save it as it is. You can add parts later too.</p>
                                </div>
                            )}
                            {showValidationMessage && (
                                <p className="text-sm text-amber-600">
                                    Some required information is missing. Please complete the highlighted fields before saving.
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {isAdmin && (
                                <label className="flex items-center gap-2 text-sm">
                                    <Switch checked={catalogOnly} onCheckedChange={setCatalogOnly} />
                                    Catalog only (not in my garage)
                                </label>
                            )}
                            <Button type="button" variant="outline" asChild>
                                <Link href={catalogOnly ? '/admin' : '/equipment'}>Cancel</Link>
                            </Button>
                            <Button type="submit" disabled={isSubmitting || !form.formState.isValid}>
                                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {confirmFewParts && totalFilled < FEW_PARTS ? 'Save anyway' : 'Save bike'}
                            </Button>
                        </div>
                    </CardFooter>
                </form>
            </Form>
        </Card>
    );
}

export default function AddBikeModelPage() {
    return (
        <AddBikeModelFormComponent />
    )
}

    

    