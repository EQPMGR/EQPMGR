

'use client';
import { friendlyError } from '@/lib/friendly-error';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { getDb } from '@/backend';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader2, Wrench, Bike, ShieldCheck } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import type { ServiceProvider, Equipment, Component } from '@/lib/types';
import { submitWorkOrderAction } from '@/app/(app)/service-providers/actions';
import { Checkbox } from './ui/checkbox';

interface RequestServiceDialogProps {
  provider: ServiceProvider;
}

export function RequestServiceDialog({ provider }: RequestServiceDialogProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [hasConsented, setHasConsented] = useState(false);
  const { user } = useAuth();
  const { toast } = useToast();

  const fetchEquipment = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
        const db = await getDb();
        let equipmentSnapshot = await db.getDocs<Equipment>(
          'equipment',
          { type: 'where', field: 'userId', op: '==', value: user.uid }
        );

        if (equipmentSnapshot.empty) {
          equipmentSnapshot = await db.getDocs<Equipment>(
            'equipment',
            { type: 'where', field: 'userId', op: '==', value: user.uid }
          );
        }

        const allEquipment = equipmentSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data } as Equipment));
        setEquipmentList(allEquipment);

        if (allEquipment.length === 1) {
            setSelectedEquipmentId(allEquipment[0].id);
        }

    } catch (error) {
      toast({ variant: 'destructive', title: "Couldn't load your gear", description: 'Please close this and try again.' });
    } finally {
      setIsLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (open) {
      fetchEquipment();
    }
  }, [open, fetchEquipment]);
  
  const handleOpenChange = (isOpen: boolean) => {
      setOpen(isOpen);
      if (!isOpen) {
          // Reset state when closing
          setStep(1);
          setSelectedEquipmentId(null);
          setSelectedService(null);
          setIsLoading(true);
          setIsSubmitting(false);
          setNotes('');
          setHasConsented(false);
      }
  }
  
  const handleNextStep = () => {
      if (step === 1 && !selectedEquipmentId) {
          toast({ title: 'Please pick a bike or item.' });
          return;
      }
       if (step === 2 && !selectedService) {
          toast({ title: 'Please pick a service.' });
          return;
      }
      setStep(prev => prev + 1);
  }

  const handleSubmit = async () => {
    if (!user || !selectedEquipmentId || !selectedService || !selectedEquipment) {
        toast({ title: 'A few things are missing', description: 'Please fill in every field.' });
        return;
    }
    if (!hasConsented) {
        toast({ title: 'Consent needed', description: 'Please tick the box to share your bike details with the shop.' });
        return;
    }
    setIsSubmitting(true);
    
    const result = await submitWorkOrderAction(await user.getIdToken(), {
        userName: user.displayName || user.email || 'Unknown User',
        userPhone: user.phone || '',
        serviceProviderId: provider.id,
        equipmentId: selectedEquipmentId,
        serviceType: selectedService,
        notes: notes,
        userConsent: hasConsented,
    });
    
    if (result.success) {
        toast({ title: 'Success!', description: result.message });
        handleOpenChange(false);
    } else {
        toast({ variant: 'destructive', title: "Couldn't send the request", description: friendlyError(result.message, 'Please try again.'), errorDetail: result.message });
    }
    
    setIsSubmitting(false);
  }

  const selectedEquipment = equipmentList.find(e => e.id === selectedEquipmentId);
  // A shop that hasn't ticked any services in its settings still takes general repairs.
  const offeredServices = Array.isArray(provider.services) && provider.services.length > 0 ? provider.services : ['repairs'];
  
  const renderStepContent = () => {
    if (isLoading) {
        return <Skeleton className="h-48 w-full" />;
    }

    switch (step) {
      case 1: // Equipment Selection
        if (equipmentList.length === 0) {
            return <p>You have no equipment. Please add gear first.</p>;
        }
        if (equipmentList.length > 1) {
          return (
            <div>
              <Label>Select your gear</Label>
              <Select onValueChange={setSelectedEquipmentId} value={selectedEquipmentId || ''}>
                <SelectTrigger>
                  <SelectValue placeholder="Select your bike or shoes..." />
                </SelectTrigger>
                <SelectContent>
                  {equipmentList.map(eq => (
                    <SelectItem key={eq.id} value={eq.id}>{eq.name} ({eq.brand} {eq.model})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        }
        // If only one piece of equipment, this step is automatically handled
        return <p className="font-medium p-2 border rounded-md bg-muted">Selected: {equipmentList[0].name}</p>;
      
      case 2: // Service Selection
        return (
          <div className="space-y-4">
            <Label>What service do you need for your {selectedEquipment?.name}?</Label>
            <RadioGroup onValueChange={setSelectedService} value={selectedService || ''}>
              {offeredServices.map(service => (
                <Label key={service} htmlFor={service} className="flex items-center gap-4 p-4 border rounded-md has-[:checked]:bg-muted">
                    <RadioGroupItem value={service} id={service} />
                    <span className="font-medium capitalize">{service.replace('-', ' ')}</span>
                </Label>
              ))}
            </RadioGroup>
          </div>
        );

      case 3: // Confirmation/Form
        return (
            <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-2">
                <Card>
                    <CardHeader><CardTitle>Athlete Details</CardTitle></CardHeader>
                    <CardContent className="text-sm space-y-2">
                        <p><strong>Name:</strong> {user?.displayName || <>Not set. <a href="/settings/profile" className="underline">Add your name</a> so the shop knows who you are.</>}</p>
                        <p><strong>Email:</strong> {user?.email || 'N/A'}</p>
                        <p><strong>Phone:</strong> {user?.phone || 'Not provided'}</p>
                    </CardContent>
                </Card>
                 <Card>
                    <CardHeader><CardTitle>Equipment Details</CardTitle></CardHeader>
                    <CardContent className="text-sm space-y-2">
                        <p><strong>Item:</strong> {selectedEquipment?.name} ({selectedEquipment?.brand} {selectedEquipment?.model})</p>
                         <p><strong>Size:</strong> {selectedEquipment?.frameSize || 'N/A'}</p>
                    </CardContent>
                </Card>
                {selectedService === 'bike-fitting' && (
                     <Card>
                        <CardHeader><CardTitle>Current Fit Measurements</CardTitle><CardDescription>This information will be sent to the bike fitter.</CardDescription></CardHeader>
                        <CardContent className="text-sm space-y-2">
                           {selectedEquipment?.fitData ? (
                               Object.entries(selectedEquipment.fitData).map(([key, value]) => (
                                   value && typeof value !== 'object' && <p key={key}><strong>{key}:</strong> {String(value)}</p>
                               ))
                           ) : (
                               <p>No fit data has been saved for this bike.</p>
                           )}
                           {selectedEquipment?.fitData?.cleatPosition && (
                                <div className='pt-2 mt-2 border-t'>
                                    <h4 className='font-semibold'>Cleat Position</h4>
                                    {Object.entries(selectedEquipment.fitData.cleatPosition).map(([key, value]) => (
                                        <p key={key}><strong>{key}:</strong> {String(value)}</p>
                                    ))}
                                </div>
                           )}
                        </CardContent>
                    </Card>
                )}
                <div>
                    <Label htmlFor="notes">
                        {selectedService === 'bike-fitting' ? 'Reason for Fit / Issues' : 'Notes for the Shop'}
                    </Label>
                    <Textarea 
                        id="notes" 
                        value={notes} 
                        onChange={(e) => setNotes(e.target.value)} 
                        placeholder={
                            selectedService === 'bike-fitting' 
                            ? "e.g., Numbness in hands, lower back pain..." 
                            : `Please describe the issue or service you need for your ${selectedEquipment?.name}...`
                        } 
                    />
                </div>
                 <div className="flex items-start space-x-3 rounded-md border p-4">
                    <Checkbox id="consent" checked={hasConsented} onCheckedChange={(checked) => setHasConsented(checked as boolean)} />
                    <div className="grid gap-1.5 leading-none">
                        <label
                        htmlFor="consent"
                        className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                        >
                        Data Sharing Consent
                        </label>
                        <p className="text-sm text-muted-foreground">
                         I consent to having <strong>{provider.shopName || provider.name}</strong> view and edit the data related to my <strong>{selectedEquipment?.name}</strong> and any associated equipment.
                        </p>
                    </div>
                </div>
            </div>
        )
      default:
        return null;
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="w-full">
            <Wrench className="mr-2 h-4 w-4"/>
            Request Service
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request Service from {provider.shopName}</DialogTitle>
          <DialogDescription>
            {step === 1 && "Select the equipment you need service for."}
            {step === 2 && "Choose the service you'd like to book."}
            {step === 3 && `Confirm details for your ${selectedService?.replace('-', ' ')}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4">
            {renderStepContent()}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>Cancel</Button>
          {step > 1 && <Button variant="secondary" onClick={() => setStep(prev => prev - 1)}>Back</Button>}
          {step < 3 && <Button onClick={handleNextStep} disabled={(step === 1 && !selectedEquipmentId) || (step === 2 && !selectedService)}>Next</Button>}
          {step === 3 && <Button onClick={handleSubmit} disabled={isSubmitting || !hasConsented}>{isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Submit Request</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
